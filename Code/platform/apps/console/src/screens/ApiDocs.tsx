import { useState } from "react";
import { Link } from "react-router-dom";
import { useApi } from "../api.js";
import { LoadingState, ErrorState } from "../components.js";
import { DeveloperTabs } from "../components/DeveloperTabs.js";

/**
 * API documentation.
 *
 * The endpoint list is rendered from contracts/openapi.yaml — the same file the CI gate reads —
 * so it cannot describe an endpoint the service does not serve, and cannot omit one it does.
 * Plain-language walkthroughs and examples sit around that contract table so a non-technical
 * merchant can understand what their website actually needs.
 */

interface Operation {
  method: string; path: string; summary: string;
  tags: string[]; auth: boolean; operationId: string;
}

interface Payload {
  info: { title?: string; version?: string; description?: string };
  servers: Array<{ url: string; description?: string }>;
  operations: Operation[];
  tags: Array<{ tag: string; count: number; description?: string }>;
  note: string;
}

const METHOD_TONE: Record<string, string> = {
  GET: "ok", POST: "info", PUT: "warn", PATCH: "warn", DELETE: "bad",
};

/** Developer page scope: only the endpoints an e-commerce website needs to take a payment. */
function isWebsiteEndpoint(o: Operation): boolean {
  if (o.path === "/v1/payments" && o.method === "POST") return true;
  if (o.path === "/v1/payments/{id}" && o.method === "GET") return true;
  return false;
}

const PAYMENT_REQUEST = `POST /v1/payments
X-Api-Key: ***
Idempotency-Key: order-1042-payment-1
Content-Type: application/json

{
  "amount": 10000,
  "currency": "INR",
  "method": "upi_collect",
  "reference": "ORDER-1042",
  "return_url": "https://shop.example.com/order/1042"
}`;

const PAYMENT_RESPONSE = `{
  "id": "pay_...",
  "status": "CREATED",
  "provider": "upi_vpa",
  "amount": 10000,
  "currency": "INR",
  "vpa": "shop@okaxis",
  "uri": "upi://pay?pa=shop%40okaxis&am=100.00&cu=INR",
  "routing": { "route_kind": "upi_vpa" }
}`;

const NODE_EXAMPLE = `// Your website backend — never in browser JavaScript
const res = await fetch(\`\${process.env.NELABS_API_URL}/v1/payments\`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "X-Api-Key": process.env.NELABS_API_KEY,
    "Idempotency-Key": "order-1042-payment-1",
  },
  body: JSON.stringify({
    amount: 10000,              // 10000 paise = ₹100
    currency: "INR",
    method: "upi_collect",
    reference: "ORDER-1042",
    return_url: "https://shop.example.com/order/1042",
  }),
});
const payment = await res.json();`;

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }
  return (
    <button type="button" className="btn btn-secondary btn-sm dev-copy-btn" onClick={() => void copy()}>
      {copied ? "Copied" : label}
    </button>
  );
}

export function ApiDocs() {
  const res = useApi<Payload>("/api/docs");

  if (res.state === "loading") return <div className="card"><LoadingState rows={6} label="Reading the API contract…" /></div>;
  if (res.state === "error") return <div className="card"><ErrorState title="The contract could not be read" message={res.error ?? "unknown error"} onRetry={res.reload} /></div>;

  const d = res.data!;
  const websiteOps = d.operations.filter(isWebsiteEndpoint);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>API documentation</h1>
          <p className="sub">
            {d.info.title ?? "Nelabs Payments API"} · v{d.info.version ?? "—"} · {websiteOps.length} website endpoints
          </p>
        </div>
        <div className="page-actions">
          <a className="btn btn-secondary btn-sm" href="/api/docs.yaml" download>Download full API contract</a>
        </div>
      </div>
      <DeveloperTabs />

      <div className="dev-info-strip" role="note">
        <span className="dev-info-dot" aria-hidden="true">i</span>
        <div>
          <strong>You do not need every endpoint to start.</strong> Most online stores only need three things:
          create a payment, check a payment, and receive webhook updates. Follow the
          <Link to="/developers/guide">Setup guide</Link> for the full checklist, or read the payment walkthrough below.
          <div className="dev-action-row" style={{ marginTop: 10 }}>
            <Link className="btn btn-primary btn-sm" to="/keys">Create a server key</Link>
            <Link className="btn btn-secondary btn-sm" to="/webhooks">Set up a webhook</Link>
          </div>
        </div>
      </div>

      <section className="dev-panel" aria-label="Accept a payment walkthrough">
        <div className="dev-panel-head">
          <div>
            <h2>Accept a payment — the 3 things your website does</h2>
            <p>A plain-language version of the payment endpoint, with an example you can adapt.</p>
          </div>
          <span className="tag ok">Start here</span>
        </div>

        <div className="dev-flow" aria-label="Payment flow">
          <div className="dev-flow-step"><strong>1 · Customer clicks Pay</strong><span>On your checkout page</span></div>
          <div className="dev-flow-arrow" aria-hidden="true">→</div>
          <div className="dev-flow-step"><strong>2 · Your server calls Nelabs</strong><span>Using your server API key</span></div>
          <div className="dev-flow-arrow" aria-hidden="true">→</div>
          <div className="dev-flow-step"><strong>3 · Show the UPI QR</strong><span>From the returned <span className="mono">uri</span></span></div>
          <div className="dev-flow-arrow" aria-hidden="true">→</div>
          <div className="dev-flow-step"><strong>4 · Verify before fulfilling</strong><span>Webhook, status check or bank reconciliation</span></div>
        </div>

        <div className="dev-walkthrough-grid">
          <div>
            <h3 className="dev-subhead">What your server sends</h3>
            <div className="dev-code-wrap">
              <div className="dev-code-head"><span>Request</span><CopyButton text={PAYMENT_REQUEST} /></div>
              <pre className="dev-code-block" style={{ margin: 0 }}>{PAYMENT_REQUEST}</pre>
            </div>
            <dl className="dev-field-list">
              <div><dt><code>amount</code> <span className="req">required</span></dt><dd>Amount in paise. <strong>10000 = ₹100.</strong></dd></div>
              <div><dt><code>currency</code> <span className="req">required</span></dt><dd>Always <code>INR</code> for UPI.</dd></div>
              <div><dt><code>method</code> <span className="req">required</span></dt><dd>Use <code>upi_collect</code> for UPI checkout.</dd></div>
              <div><dt><code>reference</code></dt><dd>Your order ID so you can match the payment to the order.</dd></div>
              <div><dt><code>return_url</code></dt><dd>Where the customer returns after paying. Add this domain to your allowed return domains.</dd></div>
              <div><dt><code>Idempotency-Key</code> <span className="req">header</span></dt><dd>One stable value per order attempt; retries return the same payment instead of charging twice.</dd></div>
            </dl>
          </div>

          <div>
            <h3 className="dev-subhead">What Nelabs sends back</h3>
            <div className="dev-code-wrap">
              <div className="dev-code-head"><span>Response — own UPI example</span><CopyButton text={PAYMENT_RESPONSE} /></div>
              <pre className="dev-code-block" style={{ margin: 0 }}>{PAYMENT_RESPONSE}</pre>
            </div>
            <div className="dev-callout">
              <strong>Important:</strong> <code>status: CREATED</code> means the payment request exists, not that money arrived.
              Show the QR from <code>uri</code>, then fulfil the order only after Nelabs confirms a verified payment.
              For own UPI that confirmation comes from bank-statement reconciliation in the console.
            </div>
          </div>
        </div>

        <h3 className="dev-subhead">Same request in your website backend (Node.js)</h3>
        <div className="dev-code-wrap">
          <div className="dev-code-head"><span>server-side example</span><CopyButton text={NODE_EXAMPLE} label="Copy code" /></div>
          <pre className="dev-code-block" style={{ margin: 0 }}>{NODE_EXAMPLE}</pre>
        </div>
      </section>

      <section className="dev-panel" aria-label="Authenticating">
        <div className="dev-panel-head">
          <div>
            <h2>Authenticating</h2>
            <p>Server callers send <span className="mono">X-Api-Key</span>. Keys are stored as hashes and must stay on your server.</p>
          </div>
          <span className="hint">keys never leave the server</span>
        </div>
        <p className="sub" style={{ margin: 0 }}>
          A key carries a purpose. A reporting key can read payments but not create them; a website checkout key can
          create and verify payments. Your website backend holds the key, so it never reaches a browser. Send it as
          <span className="mono"> X-Api-Key</span> on every request.
        </p>
      </section>

      <section className="dev-panel" aria-label="Website endpoints">
        <div className="dev-panel-head">
          <div>
            <h2>Website endpoints</h2>
            <p>Only the two calls your website needs to connect checkout: create a payment and read its status. Providers, refunds, settlements and console sign-in are managed elsewhere and are not required for website integration.</p>
          </div>
          <span className="hint">{websiteOps.length} endpoints</span>
        </div>

        {websiteOps.length === 0 ? (
          <p className="hint" style={{ margin: 0 }}>The contract declares no website payment endpoints.</p>
        ) : (
          <div className="table-wrap api-table-wrap" style={{ border: "none" }}>
            <table className="dev-key-table dev-api-table">
              <thead>
                <tr>
                  <th>Method</th>
                  <th>Path</th>
                  <th>What it does</th>
                  <th>Needs key</th>
                </tr>
              </thead>
              <tbody>
                {websiteOps.map((o) => (
                  <tr key={o.operationId + o.path}>
                    <td><span className={`tag ${METHOD_TONE[o.method] ?? "quiet"}`}>{o.method}</span></td>
                    <td className="mono">{o.path}</td>
                    <td>{o.summary || <span className="hint">no summary in the contract</span>}</td>
                    <td>{o.auth ? "API key" : <span className="hint">none</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="dev-panel" aria-label="Servers">
        <div className="dev-panel-head">
          <div>
            <h2>Servers</h2>
            <p>Base URLs declared in the contract. Your deployed Nelabs URL may differ — use the API URL given by your Nelabs operator.</p>
          </div>
          <span className="hint">from the contract</span>
        </div>
        {d.servers.length === 0 ? (
          <p className="hint" style={{ margin: 0 }}>The contract declares no servers.</p>
        ) : (
          <ul className="api-servers">
            {d.servers.map((s) => (
              <li key={s.url}><span className="mono">{s.url}</span> <span className="hint">{s.description ?? ""}</span></li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
