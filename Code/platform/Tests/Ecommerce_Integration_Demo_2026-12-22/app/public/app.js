/* Kapi & Co. demo storefront — frontend.
   Cart state is in memory. Payment approval is simulated by the Nelabs demo checkout
   through this storefront's server-side /api/payments/upi endpoint. No secret reaches the browser. */

const state = {
  products: [],
  cart: new Map(),
  integration: null,
  lastOrder: null,
  idempotencyKey: null,
  selectedOptionKey: null,
  busy: false,
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const inr = (minor, decimals = true) => `₹${(minor / 100).toLocaleString("en-IN", {
  minimumFractionDigits: decimals ? 2 : 0, maximumFractionDigits: decimals ? 2 : 0,
})}`;

let toastTimer;
function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("is-visible"), 1800);
}

function cartItems() {
  const out = [];
  for (const [id, qty] of state.cart) {
    const product = state.products.find((p) => p.id === id);
    if (product && qty > 0) out.push({ ...product, qty });
  }
  return out;
}

function cartSubtotal() {
  return cartItems().reduce((sum, item) => sum + item.priceMinor * item.qty, 0);
}

function updateCartCount() {
  const count = [...state.cart.values()].reduce((a, b) => a + b, 0);
  $$("[data-testid='cart-count']").forEach((el) => { el.textContent = String(count); });
  $("#cartTitle").textContent = count ? `Your bag (${count})` : "Your bag";
}

function renderProducts() {
  const grid = $("#productGrid");
  grid.innerHTML = state.products.map((p) => `
    <article class="product-card" data-product="${p.id}">
      <div class="product-art">
        <span class="product-tag">${p.tag}</span>
        <img src="${p.art}" alt="${p.name}" width="255" height="250">
      </div>
      <div class="product-body">
        <div class="product-topline">
          <span class="product-name">${p.name}</span>
          <span class="product-price">${inr(p.priceMinor, false)}</span>
        </div>
        <span class="product-meta">${p.meta}</span>
        <p class="product-notes">${p.notes}</p>
        <button class="add-button" type="button" data-add="${p.id}" data-testid="add-${p.id}" aria-label="Add ${p.name} to bag">Add to bag</button>
      </div>
    </article>
  `).join("");
  $$("[data-add]", grid).forEach((btn) => btn.addEventListener("click", () => addToCart(btn.dataset.add, btn)));
}

function addToCart(id, button) {
  state.cart.set(id, (state.cart.get(id) ?? 0) + 1);
  updateCartCount();
  renderCartDrawer();
  renderCheckoutSummary();
  const product = state.products.find((p) => p.id === id);
  toast(`${product?.name ?? "Item"} added to bag`);
  if (button) {
    const previous = button.textContent;
    button.textContent = "Added to bag ✓";
    button.classList.add("is-added");
    setTimeout(() => { button.textContent = previous; button.classList.remove("is-added"); }, 1200);
  }
}

function openCart() {
  renderCartDrawer();
  $("#cartDrawer").hidden = false;
  $("#cartOverlay").hidden = false;
  document.body.style.overflow = "hidden";
}

function closeCart() {
  $("#cartDrawer").hidden = true;
  $("#cartOverlay").hidden = true;
  document.body.style.overflow = "";
}

function renderCartDrawer() {
  const items = cartItems();
  const wrap = $("#cartItems");
  if (!items.length) {
    wrap.innerHTML = `<div class="cart-empty">Your bag is empty.<br>Add a small-batch coffee or a mug to get started.</div>`;
    $("#checkoutButton").disabled = true;
  } else {
    $("#checkoutButton").disabled = false;
    wrap.innerHTML = items.map((item) => `
      <div class="cart-item" data-cart-item="${item.id}">
        <div class="cart-item-art"><img src="${item.art}" alt="" width="65" height="68"></div>
        <div class="cart-item-copy">
          <strong>${item.name}</strong>
          <small>${item.meta}</small>
          <div class="cart-item-row">
            <div class="qty-control" aria-label="Quantity for ${item.name}">
              <button type="button" data-qty="dec" data-id="${item.id}" aria-label="Decrease quantity">−</button>
              <span>${item.qty}</span>
              <button type="button" data-qty="inc" data-id="${item.id}" aria-label="Increase quantity">+</button>
            </div>
            <span class="cart-item-price">${inr(item.priceMinor * item.qty)}</span>
          </div>
          <button class="remove-link" type="button" data-remove="${item.id}">Remove</button>
        </div>
      </div>
    `).join("");
    $$("[data-qty]", wrap).forEach((btn) => btn.addEventListener("click", () => {
      const id = btn.dataset.id;
      const next = (state.cart.get(id) ?? 0) + (btn.dataset.qty === "inc" ? 1 : -1);
      if (next <= 0) state.cart.delete(id); else state.cart.set(id, Math.min(10, next));
      updateCartCount(); renderCartDrawer(); renderCheckoutSummary();
    }));
    $$("[data-remove]", wrap).forEach((btn) => btn.addEventListener("click", () => {
      state.cart.delete(btn.dataset.remove);
      updateCartCount(); renderCartDrawer(); renderCheckoutSummary();
    }));
  }
  $("#cartSubtotal").textContent = inr(cartSubtotal());
}

function renderCheckoutSummary() {
  const items = cartItems();
  const wrap = $("#summaryItems");
  if (!wrap) return;
  wrap.innerHTML = items.map((item) => `
    <div class="summary-item">
      <div class="summary-thumb"><img src="${item.art}" alt="" width="50" height="50"></div>
      <div class="summary-item-copy"><strong>${item.name}</strong><small>Qty ${item.qty}</small></div>
      <span class="summary-item-price">${inr(item.priceMinor * item.qty)}</span>
    </div>
  `).join("") || `<p class="form-note">Your bag is empty. <button type="button" class="text-link" data-testid="checkout-back-shop">Back to shop</button></p>`;
  const total = cartSubtotal();
  $("#summarySubtotal").textContent = inr(total);
  $("#summaryTotal").textContent = inr(total);
  updatePayButton();
  const back = $("[data-testid='checkout-back-shop']");
  if (back) back.addEventListener("click", () => navigate("/"));
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c] ?? c));
}

function selectedOption() {
  const options = state.integration?.options ?? [];
  return options.find((o) => o.optionKey === state.selectedOptionKey) ?? options[0] ?? null;
}

function iconForOption(option) {
  if (option.logo) {
    return `<img class="pay-logo" src="${escapeHtml(option.logo)}" alt="">`;
  }
  if (option.binding?.method === "card" || option.optionKey === "method:card") {
    return `<span class="pay-icon" aria-hidden="true"><svg viewBox="0 0 28 20" width="27" height="19" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1.5" y="3" width="25" height="15" rx="3"/><path d="M1.8 8h24.4"/><path d="M6 13.2h4"/></svg></span>`;
  }
  if (option.binding?.method === "netbanking" || option.optionKey === "method:netbanking") {
    return `<span class="pay-icon" aria-hidden="true"><svg viewBox="0 0 28 24" width="26" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M3 9 14 3l11 6"/><path d="M5.5 11v8M11 11v8M17 11v8M22.5 11v8M3 21h22"/></svg></span>`;
  }
  return `<span class="pay-icon" aria-hidden="true">${escapeHtml(option.label.slice(0, 3).toUpperCase())}</span>`;
}

function renderPaymentOptions() {
  const wrap = $("#paymentOptions");
  if (!wrap) return;
  const options = state.integration?.options ?? [];
  if (!options.length) {
    wrap.innerHTML = `<p class="form-note">No payment options are available from Nelabs Checkout Studio right now.</p>`;
    return;
  }
  wrap.innerHTML = options.map((option, index) => {
    const selected = option.optionKey === state.selectedOptionKey;
    const badge = index === 0 && option.optionKey === "method:upi" ? `<span class="pay-badge">Recommended</span>` : "";
    const kind = option.kind === "provider_hosted" ? `<span class="pay-option-kind">Hosted</span>` : "";
    const testKey = option.optionKey.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
    return `
      <button type="button" class="pay-option${selected ? " is-selected" : ""}" role="radio" aria-checked="${selected}"
        data-option="${escapeHtml(option.optionKey)}" data-testid="pay-option-${escapeHtml(testKey)}">
        <span class="pay-radio" aria-hidden="true"></span>
        ${iconForOption(option)}
        <span class="pay-option-copy">
          <span class="pay-option-title"><strong>${escapeHtml(option.label)}</strong>${badge}${kind}</span>
          <span class="pay-option-copy-desc">${escapeHtml(option.description ?? "")}</span>
        </span>
      </button>`;
  }).join("");
  $$("[data-option]", wrap).forEach((button) => button.addEventListener("click", () => {
    state.selectedOptionKey = button.dataset.option;
    renderPaymentOptions();
    updatePayButton();
  }));
}

function updatePayButton() {
  const option = selectedOption();
  const label = $("#payButtonLabel");
  const demoNote = $("#payDemoNote");
  const payButton = $("#payButton");
  if (!label) return;
  if (!option) {
    label.textContent = "Payment unavailable";
    if (payButton) payButton.disabled = true;
    return;
  }
  const total = cartSubtotal();
  if (option.kind === "provider_hosted") {
    label.textContent = `Continue with ${option.label}`;
  } else if (option.optionKey === "method:card") {
    label.textContent = `Pay ${inr(total)} by Card`;
  } else {
    label.textContent = `Pay ${inr(total)} with ${option.label}`;
  }
  if (demoNote) {
    if (isLiveIntegration()) {
      demoNote.innerHTML = "You will continue to <strong>Nelabs Checkout</strong> — the original UPI QR is shown on our hosted Checkout Studio page.";
    } else {
      demoNote.innerHTML = `<strong>DEMO:</strong> simulated ${escapeHtml(option.label)} approval · no real money moves`;
    }
  }
  if (payButton) payButton.disabled = !(state.integration?.connected && option);
}

function isLiveIntegration() {
  return state.integration?.mode === "live" || state.integration?.environment === "live";
}

function showView(name) {
  for (const [id, view] of [["homeView", "home"], ["checkoutView", "checkout"], ["successView", "success"]]) {
    $(`#${id}`).hidden = view !== name;
  }
}

function navigate(pathname) {
  if (window.location.pathname !== pathname) window.history.pushState({}, "", pathname);
  renderRoute(true);
}

function renderRoute(scrollTop = false) {
  const path = window.location.pathname;
  if (path === "/checkout") {
    if (!state.cart.size) {
      window.history.replaceState({}, "", "/");
      showView("home");
      scrollTop = true;
    } else {
      showView("checkout");
      renderCheckoutSummary();
    }
  } else if (path === "/order-confirmed") {
    const liveOrderId = new URLSearchParams(window.location.search).get("order");
    if (state.lastOrder && !isLiveIntegration()) {
      renderSuccess();
      showView("success");
    } else if (isLiveIntegration() && liveOrderId) {
      showView("success");
      void renderLiveSuccess(liveOrderId);
    } else {
      window.history.replaceState({}, "", "/");
      showView("home");
      scrollTop = true;
    }
  } else {
    showView("home");
  }
  if (scrollTop) window.scrollTo({ top: 0, behavior: "instant" });
}

let integrationRetryTimer = null;

function scheduleIntegrationRetry() {
  if (integrationRetryTimer) return;
  integrationRetryTimer = setTimeout(() => {
    integrationRetryTimer = null;
    loadIntegrationStatus();
  }, 3000);
}

function applyIntegrationStatus(status) {
  state.integration = status;
  const connected = Boolean(status?.connected);
  const options = Array.isArray(status?.options) ? status.options : [];
  if (connected && options.length && !options.some((o) => o.optionKey === state.selectedOptionKey)) {
    state.selectedOptionKey = options[0].optionKey;
  }
  const dot = $("#nelabsStatusDot");
  if (dot) {
    dot.classList.toggle("is-connected", connected);
    dot.classList.toggle("is-error", !connected);
  }
  const text = $("#nelabsStatusText");
  if (text) {
    const live = isLiveIntegration();
    text.textContent = connected
      ? live
        ? `Connected to Nelabs LIVE · ${status.checkoutSetup ?? "Nelabs Checkout Studio"}.`
        : `Connected to Nelabs DEMO · ${status.checkoutSetup ?? "checkout"} · ${options.length} payment option${options.length === 1 ? "" : "s"} available.`
      : live
        ? "Nelabs live connection unavailable — retrying automatically…"
        : "Nelabs demo connection unavailable — retrying automatically…";
  }
  if (isLiveIntegration()) {
    const pill = $(".demo-pill");
    if (pill) pill.textContent = "Live checkout · Nelabs Checkout Studio";
    const optionNote = $("#paymentOptionNote");
    if (optionNote) optionNote.textContent = "Secure UPI checkout powered by Nelabs Checkout Studio. You will pay on our hosted page with the original UPI QR.";
    const badge = $(".footer-badge");
    if (badge) badge.innerHTML = `<span class="dot"></span>Live storefront · Nelabs Checkout`;
  }
  if (connected) {
    if (integrationRetryTimer) { clearTimeout(integrationRetryTimer); integrationRetryTimer = null; }
  } else {
    scheduleIntegrationRetry();
  }
  renderPaymentOptions();
  updatePayButton();
}

async function loadIntegrationStatus() {
  try {
    const res = await fetch("/api/integration/status", { cache: "no-store" });
    const body = await res.json();
    const connected = res.ok && body.connected !== false;
    applyIntegrationStatus({ ...body, connected });
  } catch {
    applyIntegrationStatus({ connected: false });
  }
}

function openIntegrationModal() {
  const modal = $("#integrationModal");
  modal.hidden = false;
  $("#intConnection").textContent = "Checking…";
  loadIntegrationStatus().then(() => {
    const s = state.integration;
    if (!s?.connected) {
      $("#intConnection").textContent = "Not connected";
      $("#intEnvironment").textContent = "DEMO · simulated";
      $("#intSetup").textContent = "—";
      $("#intOption").textContent = "—";
      $("#intExecution").textContent = "Nelabs unreachable";
      return;
    }
    const live = isLiveIntegration();
    $("#intConnection").textContent = live ? "Connected · Nelabs live account" : "Connected · Nelabs sandbox";
    $("#intEnvironment").textContent = live ? "LIVE · real UPI checkout" : "DEMO · simulated";
    $("#intSetup").textContent = s.checkoutSetup ?? (live ? "Nelabs Checkout Studio" : "E-commerce setup");
    const labels = (s.options ?? []).map((o) => o.label);
    $("#intOption").textContent = labels.length ? `${labels.length} · ${labels.join(", ")}` : "Not enabled";
    $("#intExecution").textContent = s.paymentExecution ?? (live ? "Nelabs Checkout Studio hosted checkout" : "Nelabs demo checkout simulator");
  });
}

function closeIntegrationModal() {
  $("#integrationModal").hidden = true;
}

async function openUpiModal() {
  const option = selectedOption();
  if (!option) return;
  const error = $("#upiError");
  error.hidden = true;
  error.textContent = "";
  $("#approveUpi").disabled = false;
  $("#approveUpi").textContent = "Approve demo payment";
  $("#upiCancel").disabled = false;
  $("#upiCancelX").hidden = false;
  state.idempotencyKey = (crypto.randomUUID?.() ?? `kc_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  const total = cartSubtotal();
  $("#upiModalAmount").textContent = inr(total);
  $("#paymentModalEyebrow").textContent = `Nelabs · ${option.label} · DEMO`;
  $("#upiModalTitle").textContent = option.kind === "provider_hosted"
    ? `Approve demo ${option.label} checkout`
    : `Approve demo ${option.label} payment`;
  $("#paymentModalLede").innerHTML = `A simulated ${escapeHtml(option.label)} payment request is ready for <strong>Kapi &amp; Co.</strong>`;
  $("#paymentModalMethod").textContent = `${option.label} (simulated)`;
  const isUpi = option.optionKey === "method:upi";
  $("#upiQrWrap").hidden = !isUpi;
  $("#altMethodVisual").hidden = isUpi;
  if (isUpi) {
    const qrWrap = $("#upiQrSvg");
    qrWrap.innerHTML = `<span class="qr-loading">Generating demo UPI QR…</span>`;
    $("#upiQrCaption").textContent = "From Nelabs demo UPI collections";
    $("#upiQrVpa").textContent = "";
    $("#upiQrLink").hidden = true;
    $("#approveUpi").disabled = true;
    $("#approveUpi").textContent = "Preparing UPI QR…";
    $("#paymentModalNote").textContent = "This is a DEMO UPI flow. The QR is generated from the active Nelabs demo UPI ID; no real money moves.";
    $("#upiModal").hidden = false;
    document.body.style.overflow = "hidden";
    const requestId = state.idempotencyKey;
    try {
      const res = await fetch("/api/checkout/upi-qr", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items: [...state.cart.entries()].map(([id, qty]) => ({ id, qty })), reference: "KC-1042" }),
      });
      const body = await res.json().catch(() => ({}));
      if (!$("#upiModal").hidden && state.idempotencyKey === requestId) {
        if (!res.ok || !body.qrSvg) {
          throw new Error(body.message || "Could not load the Nelabs demo UPI QR.");
        }
        $("#upiQrSvg").innerHTML = body.qrSvg;
        $("#upiQrCaption").textContent = body.caption ?? "DEMO UPI QR — no real money moves";
        $("#upiQrVpa").textContent = `${body.payee ?? "Kapi & Co."} · ${body.vpa ?? ""}`;
        if (body.shareUrl) {
          const link = $("#upiQrLink");
          link.href = body.shareUrl;
          link.hidden = false;
        }
        $("#approveUpi").disabled = false;
        $("#approveUpi").textContent = "Approve demo payment";
      }
    } catch (e) {
      if (!$("#upiModal").hidden && state.idempotencyKey === requestId) {
        $("#upiQrSvg").innerHTML = `<span class="qr-loading">UPI QR unavailable</span>`;
        $("#upiQrCaption").textContent = "Nelabs demo UPI collections could not create a QR";
        $("#upiQrVpa").textContent = e instanceof Error ? e.message : "QR unavailable";
        $("#upiQrLink").hidden = true;
        $("#approveUpi").disabled = true;
        $("#approveUpi").textContent = "Approve demo payment";
      }
    }
    return;
  }
  if (!isUpi) {
    const initials = option.kind === "provider_hosted"
      ? option.label.split(/\s+/).map((w) => w[0]).join("").slice(0, 3).toUpperCase()
      : option.optionKey === "method:card" ? "CARD" : option.optionKey === "method:netbanking" ? "NB" : option.label.slice(0, 4).toUpperCase();
    $("#altMethodMark").textContent = initials;
    $("#altMethodCaption").textContent = option.kind === "provider_hosted"
      ? "Simulated hosted checkout approval" : "Simulated method approval";
    $("#paymentModalNote").textContent = option.kind === "provider_hosted"
      ? `This is a DEMO ${option.label} hosted checkout flow. No real provider page, account or network is contacted and no real money moves.`
      : option.optionKey === "method:card"
        ? "This is a DEMO Card flow. No card details are collected, stored or sent, no card network is contacted and no real money moves."
        : `This is a DEMO ${option.label} flow. No bank, payment network or provider is contacted and no real money moves.`;
  }
  $("#upiModal").hidden = false;
  document.body.style.overflow = "hidden";
}

function closeUpiModal() {
  if (state.busy) return;
  $("#upiModal").hidden = true;
  document.body.style.overflow = "";
}

function formValues() {
  const form = $("#checkoutForm");
  const fd = new FormData(form);
  const customer = {
    email: String(fd.get("email") ?? "").trim(),
    name: String(fd.get("name") ?? "").trim(),
    phone: String(fd.get("phone") ?? "").trim(),
    address: String(fd.get("address") ?? "").trim(),
    city: String(fd.get("city") ?? "").trim(),
    pin: String(fd.get("pin") ?? "").trim(),
  };
  return { customer, items: [...state.cart.entries()].map(([id, qty]) => ({ id, qty })) };
}

function validateCheckoutForm() {
  const form = $("#checkoutForm");
  const fields = ["email", "name", "phone", "address", "city", "pin"];
  let firstInvalid = null;
  for (const name of fields) {
    const input = form.elements.namedItem(name);
    if (!(input instanceof HTMLInputElement)) continue;
    input.classList.remove("is-invalid");
    const bad = !input.checkValidity() || (name === "phone" && !/^[0-9]{10}$/.test(input.value.trim()))
      || (name === "pin" && !/^[0-9]{6}$/.test(input.value.trim()));
    if (bad) {
      input.classList.add("is-invalid");
      if (!firstInvalid) firstInvalid = input;
    }
  }
  const error = $("#checkoutError");
  if (firstInvalid) {
    error.hidden = false;
    error.textContent = "Please complete the highlighted delivery details before paying.";
    firstInvalid.focus();
    return false;
  }
  error.hidden = true;
  error.textContent = "";
  return true;
}

async function startLiveCheckout() {
  if (state.busy) return;
  const errorEl = $("#checkoutError");
  errorEl.hidden = true;
  errorEl.textContent = "";
  const option = selectedOption();
  if (!option) return;
  state.busy = true;
  state.idempotencyKey = (crypto.randomUUID?.() ?? `kc_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  const payButton = $("#payButton");
  const payLabel = $("#payButtonLabel");
  const originalLabel = payLabel?.textContent ?? "Pay";
  if (payButton) payButton.disabled = true;
  if (payLabel) payLabel.textContent = "Creating Nelabs payment…";
  try {
    const res = await fetch("/api/payments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...formValues(),
        optionKey: state.selectedOptionKey,
        idempotencyKey: state.idempotencyKey,
        orderId: "KC-1042",
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.message || "Nelabs payment could not be started.");
    if (!body.checkoutUrl) throw new Error("Nelabs did not return a hosted checkout URL.");
    if (payLabel) payLabel.textContent = "Redirecting to Nelabs Checkout…";
    window.location.assign(body.checkoutUrl);
  } catch (e) {
    state.busy = false;
    if (payButton) payButton.disabled = false;
    if (payLabel) payLabel.textContent = originalLabel;
    errorEl.hidden = false;
    errorEl.textContent = e instanceof Error ? e.message : "Payment could not be started.";
  }
}

async function approveUpiPayment() {
  if (state.busy) return;
  if (!validateCheckoutForm()) { closeUpiModal(); return; }
  state.busy = true;
  const approve = $("#approveUpi");
  const errorEl = $("#upiError");
  const activeOption = selectedOption();
  errorEl.hidden = true;
  approve.disabled = true;
  approve.textContent = `Processing ${activeOption?.label ?? "payment"} payment…`;
  $("#upiCancel").disabled = true;
  $("#upiCancelX").hidden = true;

  const payload = { ...formValues(), optionKey: state.selectedOptionKey, idempotencyKey: state.idempotencyKey };
  try {
    const started = Date.now();
    const res = await fetch("/api/payments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    // Keep the simulated approval step visible for a moment in the demo walkthrough.
    const elapsed = Date.now() - started;
    if (elapsed < 1100) await new Promise((r) => setTimeout(r, 1100 - elapsed));
    if (!res.ok || !body.payment) {
      throw new Error(body.message || "Nelabs demo checkout could not complete the payment.");
    }
    state.lastOrder = body;
    state.busy = false;
    state.cart.clear();
    updateCartCount();
    renderCartDrawer();
    $("#upiModal").hidden = true;
    document.body.style.overflow = "";
    window.history.pushState({}, "", "/order-confirmed");
    renderRoute(true);
  } catch (e) {
    state.busy = false;
    approve.disabled = false;
    approve.textContent = "Approve demo payment";
    $("#upiCancel").disabled = false;
    $("#upiCancelX").hidden = false;
    errorEl.hidden = false;
    errorEl.textContent = e instanceof Error ? e.message : "Payment could not be completed.";
  }
}

function renderSuccess() {
  const order = state.lastOrder;
  if (!order) return;
  const p = order.payment;
  $("#successName").textContent = (order.customer?.name ?? "friend").split(" ")[0];
  $("#successOrder").textContent = order.order?.id ?? "KC-1042";
  $("#successPaymentId").textContent = p.id ?? "—";
  $("#successMethod").textContent = p.optionLabel ?? "UPI";
  $("#successAmount").textContent = inr(p.amountMinor ?? order.order?.totalMinor ?? 0);
  $("#successStatus").textContent = p.statusLabel ?? "Succeeded (DEMO)";
  $("#successNote").textContent = `${order.note ?? "DEMO payment — no real money moved."} Approved via ${order.integration?.provider ?? "Nelabs demo checkout"}.`;
}

async function renderLiveSuccess(orderId) {
  const eyebrow = $("#successEyebrow");
  const title = $("#successView h1");
  const banner = $(".demo-banner");
  const nameEl = $("#successName");
  const orderEl = $("#successOrder");
  const paymentEl = $("#successPaymentId");
  const methodEl = $("#successMethod");
  const amountEl = $("#successAmount");
  const statusEl = $("#successStatus");
  const noteEl = $("#successNote");
  if (eyebrow) eyebrow.textContent = "Nelabs Checkout";
  if (title) title.textContent = "Order received";
  if (banner) banner.hidden = true;
  if (nameEl) nameEl.textContent = "friend";
  if (orderEl) orderEl.textContent = orderId;
  if (paymentEl) paymentEl.textContent = "—";
  if (methodEl) methodEl.textContent = "UPI";
  if (amountEl) amountEl.textContent = "—";
  if (statusEl) statusEl.textContent = "Checking status…";
  if (noteEl) noteEl.textContent = "Reading the latest payment status from Nelabs…";
  try {
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/status`, { cache: "no-store" });
    const s = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(s.message || "Could not read payment status.");
    if (paymentEl) paymentEl.textContent = s.paymentId ?? "—";
    if (amountEl) amountEl.textContent = inr(s.amountMinor ?? 0);
    if (statusEl) statusEl.textContent = s.statusLabel ?? s.status ?? "Unknown";
    if (title) title.textContent = s.status === "SUCCEEDED" ? "Payment verified" : "Order received";
    if (noteEl) {
      noteEl.textContent = s.status === "SUCCEEDED"
        ? "Payment is verified. Your order is confirmed. Thank you for shopping with Kapi & Co."
        : "Your order is saved. We will mark it paid only after Nelabs verifies the payment against the merchant’s bank statement or provider confirmation.";
    }
  } catch (e) {
    if (statusEl) statusEl.textContent = "Status unavailable";
    if (noteEl) noteEl.textContent = e instanceof Error ? e.message : "Could not read payment status. Refresh to try again.";
  }
}

async function init() {
  try {
    const res = await fetch("/api/catalog");
    const body = await res.json();
    state.products = Array.isArray(body.products) ? body.products : [];
    renderProducts();
  } catch {
    $("#productGrid").innerHTML = `<p class="form-note">The catalog could not be loaded. Is the demo storefront server running?</p>`;
  }

  // Static wiring
  $$("[data-link]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    navigate("/");
  }));
  $$("[data-scroll]").forEach((el) => el.addEventListener("click", (e) => {
    e.preventDefault();
    const id = el.dataset.scroll;
    if (window.location.pathname !== "/") navigate("/");
    setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  }));
  $$("[data-open-integration]").forEach((btn) => btn.addEventListener("click", (e) => {
    e.preventDefault();
    openIntegrationModal();
  }));
  $("#integrationClose").addEventListener("click", closeIntegrationModal);
  $("#integrationDone").addEventListener("click", closeIntegrationModal);
  $("#integrationModal").addEventListener("click", (e) => { if (e.target === e.currentTarget) closeIntegrationModal(); });

  $("[data-testid='cart-button']").addEventListener("click", openCart);
  $("#cartClose").addEventListener("click", closeCart);
  $("#cartOverlay").addEventListener("click", closeCart);

  $("#checkoutButton").addEventListener("click", () => {
    if (!state.cart.size) return;
    closeCart();
    navigate("/checkout");
  });
  $("[data-testid='back-to-shop']").addEventListener("click", () => navigate("/"));
  $("[data-testid='continue-shopping']").addEventListener("click", () => {
    state.lastOrder = null;
    navigate("/");
    setTimeout(() => window.scrollTo({ top: 0, behavior: "instant" }), 20);
  });

  $("#checkoutForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const error = $("#checkoutError");
    error.hidden = true;
    // Clear prior invalid states while typing again.
    $$("#checkoutForm input").forEach((i) => i.classList.remove("is-invalid"));
    if (!validateCheckoutForm()) return;
    if (!state.integration?.connected) {
      loadIntegrationStatus();
      error.hidden = false;
      error.textContent = isLiveIntegration()
        ? "Reconnecting to Nelabs live checkout — try again in a moment."
        : "Reconnecting to Nelabs demo checkout — try again in a moment.";
      return;
    }
    if (isLiveIntegration()) {
      void startLiveCheckout();
      return;
    }
    openUpiModal();
  });
  $$("#checkoutForm input").forEach((input) => input.addEventListener("input", () => {
    input.classList.remove("is-invalid");
    $("#checkoutError").hidden = true;
  }));

  $("#approveUpi").addEventListener("click", approveUpiPayment);
  $("#upiCancel").addEventListener("click", closeUpiModal);
  $("#upiCancelX").addEventListener("click", closeUpiModal);
  $("#upiModal").addEventListener("click", (e) => { if (e.target === e.currentTarget) closeUpiModal(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("#upiModal").hidden) closeUpiModal();
      else if (!$("#integrationModal").hidden) closeIntegrationModal();
      else if (!$("#cartDrawer").hidden) closeCart();
    }
  });
  window.addEventListener("popstate", () => renderRoute(false));

  await loadIntegrationStatus();
  renderCheckoutSummary();
  updateCartCount();
  renderCartDrawer();
  renderRoute(false);
}

document.addEventListener("DOMContentLoaded", init);
