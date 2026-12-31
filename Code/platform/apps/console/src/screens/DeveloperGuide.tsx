import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { DeveloperTabs } from "../components/DeveloperTabs.js";

/**
 * Developer setup guide.
 *
 * Website connection only: create a server key, allow the store return domain, add the checkout
 * call to the website, and verify payments. Payment accounts and routing are managed elsewhere.
 */

const STORAGE_KEY = "nelabs.developerGuide.v3";

const STEPS = [
  { id: "key", title: "Create a server key", who: "Owner" },
  { id: "domain", title: "Allow your store as a return address", who: "Owner" },
  { id: "checkout", title: "Send customers to Nelabs Checkout", who: "Developer" },
  { id: "verify", title: "Receive updates and verify payments", who: "Owner + developer" },
] as const;

const DEVELOPER_BRIEF = `Nelabs website integration brief

1. Server calls Nelabs only (never browser):
   POST {NELABS_API_URL}/v1/payments
   Headers: X-Api-Key: {NELABS_API_KEY}, Idempotency-Key: order-<id>-payment-1
   Body: { "amount": 10000, "currency": "INR", "method": "upi_collect",
           "reference": "ORDER-1042", "return_url": "https://shop.example.com/order/1042" }

2. Redirect the customer to checkout_url when returned:
   checkout_url opens Nelabs Checkout — our hosted Checkout Studio page.
   If checkout_url is not present, show the UPI URI from payment.uri.
   payment.status = CREATED means the request exists, not that money arrived.

3. Check status with GET /v1/payments/{id} or a webhook.
   Fulfil only after a verified SUCCEEDED outcome.

4. Register a webhook at https://shop.example.com/webhooks/nelabs and verify its signature.

Full details: Developers -> How to integrate and API key in the Nelabs console.`;

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }
  return (
    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copy()}>
      {copied ? "Copied" : label}
    </button>
  );
}

function loadDone(): Record<string, boolean> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? parsed as Record<string, boolean> : {};
  } catch {
    return {};
  }
}

export function DeveloperGuide() {
  const [done, setDone] = useState<Record<string, boolean>>(() => loadDone());

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(done)); } catch { /* private mode */ }
  }, [done]);

  const completed = STEPS.filter((s) => done[s.id]).length;
  const toggle = (id: string) => setDone((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Connect your website</h1>
          <p className="sub">Four steps to connect your website checkout to Nelabs.</p>
        </div>
        <div className="page-actions">
          <CopyButton text={DEVELOPER_BRIEF} label="Copy developer brief" />
        </div>
      </div>
      <DeveloperTabs />

      <div className="dev-info-strip" role="note">
        <span className="dev-info-dot" aria-hidden="true">i</span>
        <div>
          <strong>Website connection only.</strong> Connect your website in four steps: your site calls Nelabs and
          redirects customers to <strong>Nelabs Checkout</strong>. Providers and routing are managed separately under
          <Link to="/connectors"> Connectors</Link> and <Link to="/orchestration/routing-rules">Routing rules</Link>.
        </div>
      </div>

      <section className="dev-panel" aria-label="Your progress">
        <div className="dev-guide-progress-row">
          <div>
            <strong>{completed === 0 ? "Start with step 1" : `${completed} of ${STEPS.length} steps checked`}</strong>
            <p className="hint" style={{ margin: "3px 0 0" }}>
              Saved in this browser to keep your place. It does not change payment settings.
            </p>
          </div>
          <div className="dev-progress" aria-label={`${completed} of ${STEPS.length} steps checked`}>
            <div className="dev-progress-bar" style={{ width: `${(completed / STEPS.length) * 100}%` }} />
          </div>
          {completed > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDone({})}>Reset</button>
          )}
        </div>
      </section>

      <ol className="dev-guide-steps">
        <li className={`dev-guide-step${done.key ? " is-done" : ""}`} aria-label="Step 1">
          <label className="dev-step-check">
            <input type="checkbox" checked={Boolean(done.key)} onChange={() => toggle("key")} />
            <span className="dev-step-num">1</span>
          </label>
          <div className="dev-step-body">
            <span className="dev-role-tag">Owner</span>
            <h2>Create a server key</h2>
            <p>
              Your website backend needs a key to talk to Nelabs. Create a key with the purpose
              <strong> Website checkout</strong>. Copy it once into your server environment — never into browser code.
            </p>
            <pre className="dev-code-block" style={{ margin: "8px 0" }}>{`NELABS_API_URL=https://api.your-nelabs-domain.com
NELABS_API_KEY=***`}</pre>
            <div className="dev-step-actions">
              <Link className="btn btn-primary btn-sm" to="/keys">Create API key</Link>
            </div>
            <details className="dev-more">
              <summary>For your developer / technical details</summary>
              <p>
                Machine requests send <span className="mono">X-Api-Key</span>. “Website checkout” maps to the operator
                role: create/read/verify payments and refunds. Use “Reports &amp; accounting” for read-only exports;
                do not use “Workspace operations” for public checkout.
              </p>
            </details>
          </div>
        </li>

        <li className={`dev-guide-step${done.domain ? " is-done" : ""}`} aria-label="Step 2">
          <label className="dev-step-check">
            <input type="checkbox" checked={Boolean(done.domain)} onChange={() => toggle("domain")} />
            <span className="dev-step-num">2</span>
          </label>
          <div className="dev-step-body">
            <span className="dev-role-tag">Owner</span>
            <h2>Allow your store as a return address</h2>
            <p>
              After paying, the customer returns to your order page. Add your shop’s domain so Nelabs only redirects
              to a site you control.
            </p>
            <p className="dev-guide-note"><strong>Example:</strong> <span className="mono">https://shop.example.com</span> — the domain only, not the full order URL.</p>
            <div className="dev-step-actions">
              <Link className="btn btn-primary btn-sm" to="/settings/merchants#return-domains">Open merchant settings</Link>
            </div>
            <details className="dev-more">
              <summary>For your developer / technical details</summary>
              <p>
                Send <span className="mono">return_url</span> with the payment request. An unlisted domain is refused
                with <span className="mono">redirect_domain_not_allowed</span> (422), which prevents open redirects.
              </p>
            </details>
          </div>
        </li>

        <li className={`dev-guide-step${done.checkout ? " is-done" : ""}`} aria-label="Step 3">
          <label className="dev-step-check">
            <input type="checkbox" checked={Boolean(done.checkout)} onChange={() => toggle("checkout")} />
            <span className="dev-step-num">3</span>
          </label>
          <div className="dev-step-body">
            <span className="dev-role-tag is-dev">Developer</span>
            <h2>Send customers to Nelabs Checkout</h2>
            <p>
              <strong>Not technical?</strong> Hand this page and “Copy developer brief” to your website developer.
              Your server calls Nelabs when the customer clicks Pay, then redirects them to{" "}
              <span className="mono">checkout_url</span>. You do not need to build a UPI QR screen or card form.
            </p>
            <p className="dev-guide-note">
              <strong>The checkout page is ours:</strong> Nelabs Checkout Studio’s hosted page. It shows the merchant
              name, amount, UPI QR, payment status and a “Return to store” link. Your API key stays on your server.
            </p>
            <details className="dev-more">
              <summary>For your developer / request and response</summary>
              <pre className="dev-code-block" style={{ margin: "8px 0" }}>{`POST {NELABS_API_URL}/v1/payments
X-Api-Key: {NELABS_API_KEY}
Idempotency-Key: order-1042-payment-1
Content-Type: application/json

{
  "amount": 10000,
  "currency": "INR",
  "method": "upi_collect",
  "reference": "ORDER-1042",
  "return_url": "https://shop.example.com/order/1042"
}`}</pre>
              <pre className="dev-code-block" style={{ margin: "8px 0" }}>{`{
  "id": "pay_...",
  "status": "CREATED",
  "provider": "upi_vpa",
  "amount": 10000,
  "currency": "INR",
  "uri": "upi://pay?...",
  "checkout_url": "https://checkout.your-domain.com/pay/<signed-token>"
}`}</pre>
              <p>
                Redirect the customer to <span className="mono">checkout_url</span>. That page is
                <strong> Nelabs Checkout Studio</strong>, not your own QR screen. On replay, redirect to the returned
                checkout URL again. If <span className="mono">checkout_url</span> is absent, use the returned
                <span className="mono"> uri</span> as a fallback.
              </p>
              <p>
                Never put the API key in browser code. <span className="mono">status: CREATED</span> means the payment
                request exists, not that money arrived.
              </p>
            </details>
          </div>
        </li>

        <li className={`dev-guide-step${done.verify ? " is-done" : ""}`} aria-label="Step 4">
          <label className="dev-step-check">
            <input type="checkbox" checked={Boolean(done.verify)} onChange={() => toggle("verify")} />
            <span className="dev-step-num">4</span>
          </label>
          <div className="dev-step-body">
            <span className="dev-role-tag">Owner + developer</span>
            <h2>Receive updates and verify payments</h2>
            <p>
              Never fulfil an order just because the customer returned or said “I paid”. Use a webhook or status check,
              and mark the order paid only when Nelabs reports a verified <span className="mono">SUCCEEDED</span> payment.
            </p>
            <div className="dev-step-actions">
              <Link className="btn btn-primary btn-sm" to="/webhooks">Set up webhooks</Link>
              <Link className="btn btn-secondary btn-sm" to="/verification">Payment verification</Link>
            </div>
            <details className="dev-more">
              <summary>For your developer / webhook details</summary>
              <p>
                Register an HTTPS endpoint in Webhooks, verify the signing secret server-side, and make the handler
                idempotent. Failed deliveries retry with backoff and dead-letter after eight attempts. You can also
                poll <span className="mono">GET /v1/payments/&#123;id&#125;</span> from your backend.
              </p>
            </details>
            <details className="dev-more">
              <summary>Before going live — quick tests</summary>
              <ul className="dev-guide-list">
                <li>Payment request returns an id and expected payment details.</li>
                <li>Retry the same <span className="mono">Idempotency-Key</span> → same payment, no duplicate.</li>
                <li>Leave unpaid → never becomes <span className="mono">SUCCEEDED</span>.</li>
                <li>Verified payment → webhook/status updates and the order can be fulfilled.</li>
              </ul>
            </details>
          </div>
        </li>
      </ol>
    </div>
  );
}
