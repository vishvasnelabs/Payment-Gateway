const app = (() => {
  let el = document.getElementById("app");
  if (!el) {
    el = document.createElement("div");
    el.id = "app";
    el.className = "hidden";
    (document.querySelector("main") || document.body).appendChild(el);
  }
  return el;
})();
const header = document.querySelector(".site-header");
const footer = document.querySelector(".site-footer");
const PRODUCT = { name: "Oja Ceramic Table Lamp", variant: "Ivory glaze", priceMinor: 249900, price: "₹2,499" };
let qty = 1;
let state = { view: "product" };
let payment = null;

const fmt = (minor) => "₹" + (minor / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function setActiveNav(active) {
  document.querySelectorAll(".site-nav a").forEach((a) => a.classList.toggle("active", a.textContent.trim() === active));
}
function setBagCount(n) {
  const el = document.getElementById("bagCount");
  if (el) el.textContent = String(n);
}

function renderProduct() {
  state.view = "product";
  app.classList.add("hidden");
  app.innerHTML = "";
  document.getElementById("productView")?.classList.remove("hidden");
  document.querySelector(".story-strip")?.classList.remove("hidden");
  if (header) header.classList.remove("hidden");
  if (footer) footer.classList.remove("hidden");
  setActiveNav("Shop");
  setBagCount(qty);
}

function renderCheckout() {
  state.view = "checkout";
  setActiveNav("");
  document.getElementById("productView")?.classList.add("hidden");
  document.querySelector(".story-strip")?.classList.add("hidden");
  app.classList.remove("hidden");
  const total = PRODUCT.priceMinor * qty;
  app.innerHTML = `
    <div class="checkout-shell">
      <div class="checkout-main">
        <nav class="crumbs" aria-label="Breadcrumb"><a href="#" id="backToProduct">Shop</a><span>/</span><span>Checkout</span></nav>
        <h1>Checkout</h1>
        <p class="checkout-sub">Complete your order with UPI. This storefront is integrated with the Nelabs demo environment for payment creation and checkout.</p>

        <section class="checkout-card" aria-label="Contact and delivery">
          <h2>1 · Contact &amp; delivery</h2>
          <div class="field-grid">
            <div class="field"><label for="fullName">Full name</label><input id="fullName" value="Aarav Mehta" autocomplete="name" /></div>
            <div class="field"><label for="phone">Mobile number</label><input id="phone" value="+91 98765 43210" inputmode="tel" /></div>
            <div class="field full"><label for="email">Email</label><input id="email" value="aarav@example.com" autocomplete="email" /></div>
            <div class="field full"><label for="address">Delivery address</label><input id="address" value="14, Palm Grove Road, Bandra West, Mumbai 400050" autocomplete="street-address" /></div>
          </div>
        </section>

        <section class="checkout-card" aria-label="Payment method">
          <h2>2 · Payment method</h2>
          <div class="pay-methods" role="radiogroup" aria-label="Payment method">
            <label class="pay-method is-selected">
              <input type="radio" name="payMethod" value="upi" checked />
              <span class="method-logo upi">UPI</span>
              <span class="method-copy">
                <span class="method-title">UPI <span class="recommended">Recommended</span></span>
                <span class="method-sub">Pay instantly from any UPI app — Google Pay, PhonePe, Paytm and more.</span>
                <span class="upi-brand-row"><span class="upi-brand">Google Pay</span><span class="upi-brand">PhonePe</span><span class="upi-brand">Paytm</span><span class="upi-brand">Any UPI app</span></span>
              </span>
            </label>
            <div class="pay-method disabled" aria-disabled="true">
              <input type="radio" name="payMethod" value="card" disabled />
              <span class="method-logo">CC</span>
              <span class="method-copy">
                <span class="method-title">Card</span>
                <span class="method-sub">Not connected in this demo storefront.</span>
              </span>
            </div>
          </div>
          <div class="nelabs-note">
            <span class="nelabs-mark">N</span>
            <span>Payment orchestration by <strong>Nelabs</strong> · demo environment · payment creation uses the Nelabs demo API.</span>
          </div>
        </section>

        <div id="payError" class="side-warning hidden" role="alert" style="margin-bottom:14px"></div>
        <button class="btn btn-primary" id="payBtn" type="button">Pay ${fmt(total)} with UPI &nbsp;→</button>
        <p class="secure-line" style="margin-top:11px; justify-content:center">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>
          You will scan a UPI QR or open your UPI app. Nelabs never stores your UPI PIN or bank credentials.
        </p>
      </div>

      <aside class="order-card" aria-label="Order summary">
        <h2>Order summary</h2>
        <div class="order-item">
          <div class="order-thumb"><img src="/assets/oja-lamp.svg" alt="" /></div>
          <div><div class="order-item-name">${PRODUCT.name}</div><div class="order-item-sub">${PRODUCT.variant} · Qty ${qty}</div></div>
          <div class="order-item-price">${fmt(PRODUCT.priceMinor * qty)}</div>
        </div>
        <div class="order-line" style="margin-top:13px"><span>Subtotal</span><span>${fmt(total)}</span></div>
        <div class="order-line"><span>Delivery</span><span>Free</span></div>
        <div class="order-line"><span>GST</span><span>Included</span></div>
        <div class="order-total"><span>Total payable</span><strong>${fmt(total)}</strong></div>
        <div class="secure-line">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 3 5 6v5c0 4.2 2.8 7.6 7 9.2 4.2-1.6 7-5 7-9.2V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg>
          Secure checkout · This is a demo storefront and no real money moves.
        </div>
      </aside>
    </div>`;
  document.getElementById("backToProduct")?.addEventListener("click", (e) => { e.preventDefault(); app.innerHTML = ""; renderProduct(); });
  document.getElementById("payBtn")?.addEventListener("click", startPayment);
}

async function startPayment() {
  const btn = document.getElementById("payBtn");
  const err = document.getElementById("payError");
  if (!btn) return;
  btn.disabled = true;
  btn.textContent = "Connecting to Nelabs…";
  if (err) err.classList.add("hidden");
  try {
    const res = await fetch("/api/checkout/create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ amount_minor: PRODUCT.priceMinor * qty, reference: `KALAA-${Date.now().toString().slice(-6)}` }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.message || "Could not create the UPI payment.");
    payment = body;
    renderPay();
  } catch (e) {
    btn.disabled = false;
    btn.textContent = `Pay ${fmt(PRODUCT.priceMinor * qty)} with UPI →`;
    if (err) { err.textContent = e instanceof Error ? e.message : String(e); err.classList.remove("hidden"); }
  }
}

function renderPay() {
  state.view = "pay";
  app.classList.remove("hidden");
  window.scrollTo({ top: 0 });
  app.innerHTML = `
    <div class="pay-head">
      <button class="back-link" id="backCheckout" type="button">← Back to checkout</button>
      <span class="timer"><span class="timer-dot"></span>Request active · demo request</span>
    </div>
    <div class="pay-shell">
      <section class="pay-card" aria-label="UPI payment">
        <p class="eyebrow">UPI payment request · demo</p>
        <h1>Scan &amp; pay with UPI</h1>
        <p class="pay-to">Paying <strong>${esc(payment?.payee || "Nelabs Retail LLP")}</strong></p>
        <div class="pay-amount">${fmt(payment?.amountMinor || PRODUCT.priceMinor * qty)}</div>
        <p class="pay-to">Order reference ${esc(payment?.reference || "")}</p>
        <div class="qr-wrap" aria-label="UPI QR code">${payment?.qrSvg || ""}</div>
        <div class="vpa-row">
          <span class="vpa-chip">${esc(payment?.vpa || "nelabs.collect@okhdfcbank")}</span>
          <button class="copy-btn" id="copyVpa" type="button">Copy UPI ID</button>
        </div>
        <a class="upi-open" href="${esc(payment?.uri || "#")}">Open UPI app <span>↗</span></a>
        <button class="sim-btn" id="simulatePaid" type="button">Simulate UPI payment (demo) →</button>
        <p class="pay-note">
          Demo environment: no real money moves. In production, the customer pays from their UPI app;
          Nelabs confirms only with verified bank/provider evidence — a QR scan or customer claim never marks a payment paid.
        </p>
      </section>
      <aside class="pay-side">
        <div class="side-card">
          <h3>Payment details</h3>
          <div class="side-line"><span>Payment ID</span><strong>${esc(payment?.paymentId || "—")}</strong></div>
          <div class="side-line"><span>Method</span><strong>UPI</strong></div>
          <div class="side-line"><span>Status</span><strong>Awaiting payment</strong></div>
          <div class="side-line"><span>Environment</span><strong>Nelabs demo</strong></div>
          <div class="side-line"><span>Orchestrated by</span><strong>Nelabs</strong></div>
        </div>
        <div class="side-warning">
          <strong>Demo simulation:</strong> the button beside the QR marks this payment paid through the
          Nelabs demo console's manual-confirmation path (labelled “Manually marked paid”). That is a
          human assertion for demonstration, not verified bank evidence.
        </div>
      </aside>
    </div>`;
  document.getElementById("backCheckout")?.addEventListener("click", renderCheckout);
  document.getElementById("copyVpa")?.addEventListener("click", async () => {
    const btn = document.getElementById("copyVpa");
    try { await navigator.clipboard.writeText(payment?.vpa || ""); if (btn) btn.textContent = "Copied"; } catch { if (btn) btn.textContent = payment?.vpa || ""; }
  });
  document.getElementById("simulatePaid")?.addEventListener("click", simulatePaid);
}

async function simulatePaid() {
  const btn = document.getElementById("simulatePaid");
  if (!btn || !payment?.paymentId) return;
  btn.disabled = true;
  btn.textContent = "Confirming via Nelabs demo API…";
  try {
    const res = await fetch("/api/checkout/simulate-paid", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payment_id: payment.paymentId }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.message || "Could not simulate the payment.");
    payment = { ...payment, ...body };
    renderSuccess();
  } catch (e) {
    btn.disabled = false;
    btn.textContent = "Simulate UPI payment (demo) →";
    alert(e instanceof Error ? e.message : String(e));
  }
}

function renderSuccess() {
  state.view = "success";
  window.scrollTo({ top: 0 });
  const total = PRODUCT.priceMinor * qty;
  app.innerHTML = `
    <div class="success-shell">
      <div class="success-icon" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="31" height="31" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m8 16.5 5.2 5.2L24 10.5"/></svg>
      </div>
      <p class="eyebrow">Demo order confirmed · simulated UPI payment</p>
      <h1>Thank you, Aarav.</h1>
      <p class="success-sub">Your order is confirmed in this demo storefront. Payment was marked paid in the Nelabs demo environment using the labelled manual-confirmation path.</p>
      <div class="receipt">
        <div class="receipt-row"><span>Order</span><strong>KALAA-${esc(String(payment?.reference || "").replace(/^KALAA-/, "")) || "1042"}</strong></div>
        <div class="receipt-row"><span>Item</span><strong>${PRODUCT.name} · Qty ${qty}</strong></div>
        <div class="receipt-row"><span>Amount paid</span><strong>${fmt(total)}</strong></div>
        <div class="receipt-row"><span>Payment method</span><strong>UPI</strong></div>
        <div class="receipt-row"><span>Nelabs payment ID</span><strong>${esc(payment?.paymentId || "—")}</strong></div>
        <div class="receipt-row"><span>Payment status</span><strong><span class="status-pill">SUCCEEDED · demo</span></strong></div>
        <div class="receipt-row"><span>Confirmation label</span><strong>${esc(payment?.label || "Manually marked paid")} — demo simulation</strong></div>
        <div class="receipt-row"><span>Delivery</span><strong>3–5 working days</strong></div>
      </div>
      <div class="success-actions">
        <a class="btn-outline" href="${esc(payment?.consoleUrl || "#")}" target="_blank" rel="noreferrer">Open in Nelabs console ↗</a>
        <button class="btn-outline" id="backHome" type="button">Back to store</button>
      </div>
      <div class="demo-disclaimer">
        <strong>Demo only.</strong> This is a simulated UPI payment recorded for a product walkthrough.
        No real money moved and this order is not a real purchase. In a live integration, payment
        confirmation requires verified bank-statement or provider evidence; a customer UTR claim or
        manual mark-paid is never treated as verified success.
      </div>
    </div>`;
  document.getElementById("backHome")?.addEventListener("click", () => { payment = null; app.innerHTML = ""; renderProduct(); });
}

// Product interactions
document.querySelectorAll("[data-qty]").forEach((b) => b.addEventListener("click", () => {
  const delta = Number(b.getAttribute("data-qty"));
  qty = Math.max(1, Math.min(5, qty + delta));
  const v = document.getElementById("qtyValue"); if (v) v.textContent = String(qty);
  setBagCount(qty);
}));
document.querySelectorAll(".swatch").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll(".swatch").forEach((x) => x.classList.remove("is-selected"));
  b.classList.add("is-selected");
  const name = document.querySelector(".swatch-name"); if (name) name.textContent = b.getAttribute("aria-label") || "Ivory";
}));
document.getElementById("buyNow")?.addEventListener("click", () => { renderCheckout(); window.scrollTo({ top: 0 }); });
document.getElementById("addToBag")?.addEventListener("click", () => {
  const btn = document.getElementById("addToBag");
  if (btn) { btn.textContent = "Added to bag ✓"; setTimeout(() => { btn.textContent = "Add to bag"; }, 1400); }
});

renderProduct();
