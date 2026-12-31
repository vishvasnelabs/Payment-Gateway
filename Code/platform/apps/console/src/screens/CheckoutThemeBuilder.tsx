import { useCallback, useEffect, useMemo, useState } from "react";
import { normalizeTheme, presetTheme, THEME_TEMPLATES, type CheckoutTheme, type ThemeTemplate } from "../checkout_theme.js";

interface ThemeVersion {
  id: string; versionNumber: number; config: CheckoutTheme; template: string;
  createdBy: string; createdAt: string; publishedBy: string; publishedAt: string;
}
interface ThemePayload {
  source: "live" | "demo";
  draft: CheckoutTheme; draftVersion: number; updatedBy: string; updatedAt: string;
  published: ThemeVersion | null; versions: ThemeVersion[];
  allowedMethodKeys: string[]; templates: string[]; presets: Record<string, CheckoutTheme>;
  note?: string;
}
const METHOD_LABELS: Record<string, string> = { "method:upi": "UPI", "method:card": "Card", "method:netbanking": "Netbanking" };
const SAMPLE_ORDER = {
  items: [
    { name: "Handloom cotton kurta", description: "Sample product", quantity: 1, unit_amount_minor: 139900 },
    { name: "Gift wrap", description: "Sample add-on", quantity: 1, unit_amount_minor: 10000 },
  ],
  subtotal_minor: 149900, shipping_minor: 0, tax_minor: 0, total_minor: 149900,
};
const money = (minor: number) => `₹${(minor / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function CheckoutThemeBuilder({ live }: { live: boolean }) {
  const [payload, setPayload] = useState<ThemePayload | null>(null);
  const [draft, setDraft] = useState<CheckoutTheme | null>(null);
  const [draftVersion, setDraftVersion] = useState(1);
  const [device, setDevice] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [busy, setBusy] = useState<"load" | "save" | "publish" | "restore" | "asset" | null>("load");
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [section, setSection] = useState<"branding" | "appearance" | "layout" | "payment" | "summary" | "footer">("branding");

  const load = useCallback(async () => {
    setBusy("load"); setMessage(null);
    try {
      const r = await fetch("/api/checkout-themes", { credentials: "same-origin" });
      const body = await r.json() as ThemePayload & { error?: string; message?: string };
      if (!r.ok) throw new Error(body.message ?? body.error ?? "Theme could not be loaded.");
      setPayload(body);
      setDraft(normalizeTheme(body.draft));
      setDraftVersion(body.draftVersion);
      setDirty(false);
      if (body.draft.branding.logoAssetId) setLogoPreview(`/api/checkout-themes/assets/${body.draft.branding.logoAssetId}`);
    } catch (e) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : "Theme could not be loaded." });
    } finally { setBusy(null); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const allowed = payload?.allowedMethodKeys ?? ["method:upi"];
  const update = (fn: (d: CheckoutTheme) => CheckoutTheme) => {
    setDraft((prev) => prev ? fn(prev) : prev);
    setDirty(true); setMessage(null);
  };
  const patch = <K extends keyof CheckoutTheme>(section: K, value: Partial<CheckoutTheme[K]>) => {
    update((d) => ({ ...d, [section]: { ...(d[section] as object), ...(value as object) } } as CheckoutTheme));
  };

  function applyTemplate(tpl: ThemeTemplate) {
    update((d) => {
      const next = presetTheme(tpl);
      const kept = d.payment.methodKeys.filter((k) => allowed.includes(k));
      return { ...next, payment: { ...next.payment, methodKeys: kept.length ? kept : allowed.slice(0, 1) } };
    });
  }

  async function saveDraft() {
    if (!draft || busy) return;
    setBusy("save"); setMessage(null);
    try {
      const r = await fetch("/api/checkout-themes/draft", {
        method: "PUT", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ draft, draft_version: draftVersion }),
      });
      const body = await r.json() as { data?: ThemePayload; error?: string; message?: string; errors?: Array<{ message: string }> };
      if (!r.ok || !body.data) throw new Error(body.message ?? body.errors?.[0]?.message ?? body.error ?? "Theme draft could not be saved.");
      setPayload((p) => p ? { ...p, ...body.data } : p);
      setDraft(normalizeTheme(body.data.draft)); setDraftVersion(body.data.draftVersion); setDirty(false);
      setMessage({ kind: "ok", text: "Draft saved. Publish to use it on new checkout links." });
    } catch (e) { setMessage({ kind: "err", text: e instanceof Error ? e.message : "Theme draft could not be saved." }); }
    finally { setBusy(null); }
  }

  async function publish() {
    if (!draft || busy) return;
    setBusy("publish"); setMessage(null);
    try {
      if (dirty) {
        const saveRes = await fetch("/api/checkout-themes/draft", {
          method: "PUT", credentials: "same-origin", headers: { "content-type": "application/json" },
          body: JSON.stringify({ draft, draft_version: draftVersion }),
        });
        const saveBody = await saveRes.json() as { data?: ThemePayload; message?: string; errors?: Array<{ message: string }> };
        if (!saveRes.ok || !saveBody.data) throw new Error(saveBody.message ?? saveBody.errors?.[0]?.message ?? "Theme draft could not be saved before publishing.");
        setDraftVersion(saveBody.data.draftVersion); setDirty(false);
      }
      const r = await fetch("/api/checkout-themes/publish", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}" });
      const body = await r.json() as { data?: ThemePayload; version?: ThemeVersion; message?: string; error?: string };
      if (!r.ok || !body.data) throw new Error(body.message ?? body.error ?? "Theme could not be published.");
      setPayload((p) => p ? { ...p, ...body.data } : p);
      setDraft(normalizeTheme(body.data.draft)); setDraftVersion(body.data.draftVersion);
      setMessage({ kind: "ok", text: `Published version ${body.version?.versionNumber ?? body.data.published?.versionNumber ?? ""}. New checkout links will use it; existing links keep their version.` });
    } catch (e) { setMessage({ kind: "err", text: e instanceof Error ? e.message : "Theme could not be published." }); }
    finally { setBusy(null); }
  }

  async function restore(id: string, versionNumber: number) {
    if (busy) return;
    setBusy("restore"); setMessage(null);
    try {
      const r = await fetch(`/api/checkout-themes/versions/${encodeURIComponent(id)}/restore`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}" });
      const body = await r.json() as { data?: ThemePayload; message?: string; error?: string };
      if (!r.ok || !body.data) throw new Error(body.message ?? body.error ?? "Version could not be restored.");
      setPayload((p) => p ? { ...p, ...body.data } : p);
      setDraft(normalizeTheme(body.data.draft)); setDraftVersion(body.data.draftVersion); setDirty(false);
      setMessage({ kind: "ok", text: `Version ${versionNumber} restored into the draft. Publish to apply it to new links.` });
    } catch (e) { setMessage({ kind: "err", text: e instanceof Error ? e.message : "Version could not be restored." }); }
    finally { setBusy(null); }
  }

  async function uploadLogo(file: File) {
    if (busy) return;
    setBusy("asset"); setMessage(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("Could not read the image file."));
        reader.readAsDataURL(file);
      });
      const r = await fetch("/api/checkout-themes/assets", {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ filename: file.name, mime: file.type, base64, kind: "logo" }),
      });
      const body = await r.json() as { data?: { id: string; preview_url?: string }; message?: string; error?: string };
      if (!r.ok || !body.data) throw new Error(body.message ?? body.error ?? "Logo could not be uploaded.");
      update((d) => ({ ...d, branding: { ...d.branding, logoAssetId: body.data!.id } }));
      setLogoPreview(body.data.preview_url ?? `/api/checkout-themes/assets/${body.data.id}`);
      setMessage({ kind: "ok", text: "Logo uploaded. Save draft and publish to use it on new checkout links." });
    } catch (e) { setMessage({ kind: "err", text: e instanceof Error ? e.message : "Logo could not be uploaded." }); }
    finally { setBusy(null); }
  }

  const previewStyle = useMemo(() => {
    if (!draft) return {};
    const t = draft;
    const scale = t.appearance.fontScale === "small" ? 0.92 : t.appearance.fontScale === "large" ? 1.08 : 1;
    const gap = t.appearance.spacing === "compact" ? 10 : t.appearance.spacing === "spacious" ? 22 : 16;
    const pad = t.appearance.spacing === "compact" ? 16 : t.appearance.spacing === "spacious" ? 30 : 24;
    const btnRadius = t.appearance.buttonStyle === "pill" ? 999 : t.appearance.buttonRadius;
    const font = t.appearance.fontFamily === "serif" ? 'Georgia, "Times New Roman", serif' : t.appearance.fontFamily === "mono" ? "ui-monospace, Menlo, monospace" : '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
    return {
      background: t.branding.backgroundColor, color: t.branding.textColor, fontFamily: font,
      fontSize: `${Math.round(14 * scale)}px`, padding: pad, borderRadius: t.appearance.borderRadius,
      ["--brand" as string]: t.branding.primaryColor, ["--surface" as string]: t.branding.surfaceColor,
      ["--border" as string]: t.appearance.mode === "dark" ? "#334155" : "#E2E8F0",
      ["--muted" as string]: t.appearance.mode === "dark" ? "#94A3B8" : "#64748B",
      ["--gap" as string]: `${gap}px`, ["--btn-radius" as string]: `${btnRadius}px`,
      ["--input-radius" as string]: `${t.appearance.inputRadius}px`,
    } as React.CSSProperties;
  }, [draft]);

  if (busy === "load" && !draft) return <div className="card"><p className="hint">Loading theme builder…</p></div>;
  if (!draft || !payload) return <div className="card"><p role="alert">{message?.text ?? "Theme builder is unavailable."}</p><button type="button" className="btn btn-secondary" onClick={() => void load()}>Try again</button></div>;

  const deviceWidth = device === "mobile" ? 390 : device === "tablet" ? 768 : 1100;
  const methods = draft.payment.methodKeys.filter((k) => allowed.includes(k));
  const toggleMethod = (key: string) => {
    update((d) => {
      const has = d.payment.methodKeys.includes(key);
      if (has && d.payment.methodKeys.length <= 1) return d;
      return { ...d, payment: { ...d.payment, methodKeys: has ? d.payment.methodKeys.filter((k) => k !== key) : [...d.payment.methodKeys, key] } };
    });
  };
  const sections: Array<{ id: typeof section; label: string }> = [
    { id: "branding", label: "Branding" },
    { id: "appearance", label: "Appearance" },
    { id: "layout", label: "Layout" },
    { id: "payment", label: "Payment" },
    { id: "summary", label: "Order summary" },
    { id: "footer", label: "Footer" },
  ];
  const templateLabel = (t: string) => t[0]!.toUpperCase() + t.slice(1);

  return (
    <div className="tb-shell" aria-label="Checkout Theme Builder">
      <section className="card tb-toolbar">
        <div className="tb-toolbar-row">
          <label className="tb-field">Template
            <select className="select" value={draft.template} onChange={(e) => applyTemplate(e.target.value as ThemeTemplate)} aria-label="Template">
              {THEME_TEMPLATES.map((t) => <option key={t} value={t}>{templateLabel(t)}</option>)}
            </select>
          </label>
          <div className="tb-field">Preview device
            <div className="tb-device-group" role="group" aria-label="Preview device">
              {(["desktop", "tablet", "mobile"] as const).map((d) => (
                <button key={d} type="button" className={`btn ${device === d ? "btn-primary" : "btn-secondary"}`} onClick={() => setDevice(d)} aria-pressed={device === d}>{templateLabel(d)}</button>
              ))}
            </div>
          </div>
          <div className="tb-toolbar-status">
            <span className={`tb-status-badge ${payload.source === "demo" ? "" : payload.published ? "is-published" : ""}`}>
              {payload.source === "demo" ? "Demo theme · local only" : payload.published ? `Published v${payload.published.versionNumber}` : "Not published"}
            </span>
            {dirty && <span className="tb-status-badge is-dirty">Unsaved changes</span>}
            <button type="button" className="btn btn-secondary" onClick={() => void saveDraft()} disabled={busy !== null}>{busy === "save" ? "Saving…" : "Save draft"}</button>
            <button type="button" className="btn btn-primary" onClick={() => void publish()} disabled={busy !== null}>{busy === "publish" ? "Publishing…" : "Publish"}</button>
          </div>
        </div>
        {message && <p className={`tb-msg ${message.kind === "ok" ? "is-ok" : "is-err"}`} role={message.kind === "ok" ? "status" : "alert"}>{message.text}</p>}
        {payload.note && <p className="tb-msg is-note">{payload.note}</p>}
      </section>

      <div className="tb-layout">
        <section className="card tb-editor" aria-label="Customisation controls">
          <div className="tb-section-nav" role="tablist" aria-label="Theme settings sections">
            {sections.map((s) => (
              <button key={s.id} type="button" role="tab" aria-selected={section === s.id} aria-controls="tb-section-panel"
                className="tb-section-tab" onClick={() => setSection(s.id)}>{s.label}</button>
            ))}
          </div>
          <div className="tb-section-body" id="tb-section-panel" role="tabpanel">

            {section === "branding" && (
              <>
                <div className="tb-section-head">
                  <h3>Branding</h3>
                  <p>Your business name, logo and colours on the hosted checkout page.</p>
                </div>
                <label className="tb-field">Logo
                  <input className="tb-file" type="file" accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadLogo(f); }} disabled={busy !== null} />
                  <span className="tb-field-note">PNG, JPEG or WebP · up to 512 KB.</span>
                </label>
                {draft.branding.logoAssetId && (
                  <div className="tb-logo-row">
                    <img src={logoPreview ?? `/api/checkout-themes/assets/${draft.branding.logoAssetId}`} alt="Logo preview" />
                    <span className="tb-logo-meta">Uploaded logo will appear on new checkout links after publishing.</span>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => { update((d) => ({ ...d, branding: { ...d.branding, logoAssetId: null } })); setLogoPreview(null); }}>Remove</button>
                  </div>
                )}
                <label className="tb-field">Brand name
                  <input className="input" value={draft.branding.brandName} maxLength={60} onChange={(e) => patch("branding", { brandName: e.target.value })} />
                </label>
                <div className="tb-grid-2">
                  <label className="tb-color">Primary
                    <span className="tb-color-box"><input type="color" value={draft.branding.primaryColor} onChange={(e) => patch("branding", { primaryColor: e.target.value })} /><code>{draft.branding.primaryColor}</code></span>
                  </label>
                  <label className="tb-color">Secondary
                    <span className="tb-color-box"><input type="color" value={draft.branding.secondaryColor} onChange={(e) => patch("branding", { secondaryColor: e.target.value })} /><code>{draft.branding.secondaryColor}</code></span>
                  </label>
                  <label className="tb-color">Background
                    <span className="tb-color-box"><input type="color" value={draft.branding.backgroundColor} onChange={(e) => patch("branding", { backgroundColor: e.target.value })} /><code>{draft.branding.backgroundColor}</code></span>
                  </label>
                  <label className="tb-color">Surface
                    <span className="tb-color-box"><input type="color" value={draft.branding.surfaceColor} onChange={(e) => patch("branding", { surfaceColor: e.target.value })} /><code>{draft.branding.surfaceColor}</code></span>
                  </label>
                  <label className="tb-color">Text
                    <span className="tb-color-box"><input type="color" value={draft.branding.textColor} onChange={(e) => patch("branding", { textColor: e.target.value })} /><code>{draft.branding.textColor}</code></span>
                  </label>
                  <p className="tb-color-note">Text needs at least 4.5:1 contrast against the background.</p>
                </div>
                <label className="tb-field">Header message
                  <input className="input" value={draft.branding.headerMessage} maxLength={240} onChange={(e) => patch("branding", { headerMessage: e.target.value })} placeholder="Optional note above the amount" />
                </label>
                <label className="tb-field">Footer message
                  <input className="input" value={draft.branding.footerMessage} maxLength={240} onChange={(e) => patch("branding", { footerMessage: e.target.value })} placeholder="Optional note below the payment details" />
                </label>
              </>
            )}

            {section === "appearance" && (
              <>
                <div className="tb-section-head">
                  <h3>Appearance</h3>
                  <p>Typography, controls and spacing for the checkout surface.</p>
                </div>
                <div className="tb-grid-2">
                  <label className="tb-field">Theme
                    <select className="select" value={draft.appearance.mode} onChange={(e) => patch("appearance", { mode: e.target.value as "light" | "dark" })}><option value="light">Light</option><option value="dark">Dark</option></select>
                  </label>
                  <label className="tb-field">Typography
                    <select className="select" value={draft.appearance.fontFamily} onChange={(e) => patch("appearance", { fontFamily: e.target.value as CheckoutTheme["appearance"]["fontFamily"] })}><option value="system">System</option><option value="serif">Serif</option><option value="mono">Mono</option></select>
                  </label>
                  <label className="tb-field">Font scale
                    <select className="select" value={draft.appearance.fontScale} onChange={(e) => patch("appearance", { fontScale: e.target.value as CheckoutTheme["appearance"]["fontScale"] })}><option value="small">Small</option><option value="standard">Standard</option><option value="large">Large</option></select>
                  </label>
                  <label className="tb-field">Button style
                    <select className="select" value={draft.appearance.buttonStyle} onChange={(e) => patch("appearance", { buttonStyle: e.target.value as CheckoutTheme["appearance"]["buttonStyle"] })}><option value="solid">Solid</option><option value="outline">Outline</option><option value="pill">Pill</option></select>
                  </label>
                  <label className="tb-field">Input style
                    <select className="select" value={draft.appearance.inputStyle} onChange={(e) => patch("appearance", { inputStyle: e.target.value as CheckoutTheme["appearance"]["inputStyle"] })}><option value="outline">Outline</option><option value="filled">Filled</option><option value="underline">Underline</option></select>
                  </label>
                  <label className="tb-field">Border style
                    <select className="select" value={draft.appearance.borderStyle} onChange={(e) => patch("appearance", { borderStyle: e.target.value as CheckoutTheme["appearance"]["borderStyle"] })}><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="none">None</option></select>
                  </label>
                  <label className="tb-field">Corner radius
                    <input className="input" type="number" min={0} max={28} value={draft.appearance.borderRadius} onChange={(e) => patch("appearance", { borderRadius: Number(e.target.value) })} />
                  </label>
                  <label className="tb-field">Button radius
                    <input className="input" type="number" min={0} max={24} value={draft.appearance.buttonRadius} onChange={(e) => patch("appearance", { buttonRadius: Number(e.target.value) })} />
                  </label>
                </div>
                <label className="tb-field">Spacing
                  <select className="select" value={draft.appearance.spacing} onChange={(e) => patch("appearance", { spacing: e.target.value as CheckoutTheme["appearance"]["spacing"] })}><option value="compact">Compact</option><option value="comfortable">Comfortable</option><option value="spacious">Spacious</option></select>
                </label>
              </>
            )}

            {section === "layout" && (
              <>
                <div className="tb-section-head">
                  <h3>Layout</h3>
                  <p>How the payment form and order summary are arranged on the page.</p>
                </div>
                <div className="tb-grid-2">
                  <label className="tb-field">Checkout layout
                    <select className="select" value={draft.layout.layout} onChange={(e) => patch("layout", { layout: e.target.value as CheckoutTheme["layout"]["layout"] })}><option value="summary-right">Summary right</option><option value="single">Single column</option><option value="summary-top">Summary top</option><option value="centered">Centered</option></select>
                  </label>
                  <label className="tb-field">Max width
                    <input className="input" type="number" min={640} max={1280} value={draft.layout.maxWidth} onChange={(e) => patch("layout", { maxWidth: Number(e.target.value) })} />
                  </label>
                  <label className="tb-field">Content position
                    <select className="select" value={draft.layout.contentPosition} onChange={(e) => patch("layout", { contentPosition: e.target.value as "left" | "center" })}><option value="center">Center</option><option value="left">Left</option></select>
                  </label>
                </div>
              </>
            )}

            {section === "payment" && (
              <>
                <div className="tb-section-head">
                  <h3>Payment methods</h3>
                  <p>Choose which available methods to display. Payment order and provider selection are managed in Payment setup under Change options.</p>
                </div>
                <div className="tb-check-list" role="group" aria-label="Visible payment methods">
                  {allowed.map((key) => {
                    const checked = methods.includes(key);
                    return (
                      <label key={key} className="tb-check">
                        <input type="checkbox" checked={checked} onChange={() => toggleMethod(key)} disabled={checked && methods.length <= 1} />
                        <span>{METHOD_LABELS[key] ?? key}</span>
                      </label>
                    );
                  })}
                </div>
                <p className="tb-field-note">Only methods supported by the active checkout setup can be shown. At least one method must remain visible.</p>
                <div className="tb-grid-2">
                  <label className="tb-field">Option layout
                    <select className="select" value={draft.payment.optionLayout} onChange={(e) => patch("payment", { optionLayout: e.target.value as "list" | "grid" })}><option value="list">List</option><option value="grid">Grid</option></select>
                  </label>
                </div>
                <label className="tb-check">
                  <input type="checkbox" checked={draft.payment.showDescriptions} onChange={(e) => patch("payment", { showDescriptions: e.target.checked })} />
                  <span>Show method descriptions</span>
                </label>
              </>
            )}

            {section === "summary" && (
              <>
                <div className="tb-section-head">
                  <h3>Order summary</h3>
                  <p>Choose which product and total details are shown when the merchant website sends an order snapshot.</p>
                </div>
                <div className="tb-check-grid">
                  {([
                    ["showItems", "Show product items"], ["showDescriptions", "Show descriptions"], ["showImages", "Show product images"],
                    ["showSubtotal", "Show subtotal"], ["showShipping", "Show shipping"], ["showTax", "Show tax"], ["showTotal", "Show total"],
                  ] as const).map(([key, label]) => (
                    <label key={key} className="tb-check">
                      <input type="checkbox" checked={draft.orderSummary[key]} onChange={(e) => patch("orderSummary", { [key]: e.target.checked } as Partial<CheckoutTheme["orderSummary"]>)} />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </>
            )}

            {section === "footer" && (
              <>
                <div className="tb-section-head">
                  <h3>Footer &amp; trust</h3>
                  <p>Support details, policy links and reassurance shown beneath the order summary.</p>
                </div>
                <div className="tb-grid-2">
                  <label className="tb-field">Support email
                    <input className="input" value={draft.footer.supportEmail} maxLength={120} onChange={(e) => patch("footer", { supportEmail: e.target.value })} placeholder="support@example.com" />
                  </label>
                  <label className="tb-field">Support phone
                    <input className="input" value={draft.footer.supportPhone} maxLength={40} onChange={(e) => patch("footer", { supportPhone: e.target.value })} placeholder="+91 …" />
                  </label>
                  <label className="tb-field">Support hours
                    <input className="input" value={draft.footer.supportHours} maxLength={80} onChange={(e) => patch("footer", { supportHours: e.target.value })} placeholder="Mon–Sat, 10 am–6 pm" />
                  </label>
                </div>
                <div className="tb-grid-2">
                  <label className="tb-field">Terms URL
                    <input className="input" value={draft.footer.termsUrl} maxLength={400} onChange={(e) => patch("footer", { termsUrl: e.target.value })} placeholder="https://…" />
                  </label>
                  <label className="tb-field">Privacy URL
                    <input className="input" value={draft.footer.privacyUrl} maxLength={400} onChange={(e) => patch("footer", { privacyUrl: e.target.value })} placeholder="https://…" />
                  </label>
                </div>
                <label className="tb-field">Custom footer message
                  <input className="input" value={draft.footer.customMessage} maxLength={240} onChange={(e) => patch("footer", { customMessage: e.target.value })} />
                </label>
                <label className="tb-field">Trust note
                  <input className="input" value={draft.footer.trustNote} maxLength={240} onChange={(e) => patch("footer", { trustNote: e.target.value })} />
                </label>
              </>
            )}
          </div>
        </section>

        <div className="tb-preview-col">
          <div className="card tb-preview-card" aria-label="Live checkout preview">
            <div className="tb-preview-head">
              <div className="tb-preview-title">
                <strong>Live preview</strong>
                <span>Sample order — preview only. No checkout session or payment is created.</span>
              </div>
              <span className="pill">{device}</span>
            </div>
            <div className="tb-device-frame">
              <div className="tb-device-stage" style={{ width: deviceWidth, maxWidth: "100%" }}>
                <div style={previewStyle}>
                  <div style={{ display: "grid", gap: "var(--gap)", gridTemplateColumns: draft.layout.layout === "summary-right" && device !== "mobile" ? "minmax(0,1.2fr) minmax(220px,.8fr)" : "1fr" }}>
                    <section style={{ background: "var(--surface)", border: `1px ${draft.appearance.borderStyle} var(--border)`, borderRadius: draft.appearance.borderRadius, padding: "var(--gap)" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, fontWeight: 700 }}>
                        {draft.branding.logoAssetId && logoPreview ? <img src={logoPreview} alt="Logo" style={{ maxHeight: 36, maxWidth: 140 }} /> : <span style={{ width: 28, height: 28, borderRadius: 8, background: "var(--brand)", color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{(draft.branding.brandName || "N").slice(0, 1).toUpperCase()}</span>}
                        <span>{draft.branding.brandName || "Nelabs"}</span>
                        <span style={{ marginLeft: "auto", fontSize: 10, color: "var(--muted)", textTransform: "uppercase" }}>Checkout Studio</span>
                      </div>
                      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--brand)" }}>{payload.source === "demo" ? "Demo only" : "Secure hosted checkout"}</div>
                      <h2 style={{ margin: "4px 0" }}>{payload.source === "demo" ? "Demo checkout preview" : "Checkout"}</h2>
                      {draft.branding.headerMessage && <p style={{ color: "var(--muted)", fontSize: ".86em", margin: "4px 0" }}>{draft.branding.headerMessage}</p>}
                      <div style={{ fontSize: "2em", fontWeight: 700, margin: "12px 0 4px" }}>{money(SAMPLE_ORDER.total_minor)}</div>
                      <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
                        {methods.map((k, i) => (
                          <div key={k} style={{ border: `1px ${draft.appearance.borderStyle} ${i === 0 ? "var(--brand)" : "var(--border)"}`, borderRadius: draft.appearance.inputRadius, padding: "9px 11px", display: "flex", gap: 8, alignItems: "center" }}>
                            <span style={{ width: 12, height: 12, borderRadius: 999, border: `2px solid ${i === 0 ? "var(--brand)" : "var(--border)"}`, background: i === 0 ? "var(--brand)" : "transparent" }} />
                            <strong>{METHOD_LABELS[k] ?? k}</strong>
                            {draft.payment.showDescriptions && <span style={{ color: "var(--muted)", fontSize: ".82em" }}>{k === "method:upi" ? "Pay with any UPI app" : "Available payment method"}</span>}
                          </div>
                        ))}
                      </div>
                      <div style={{ marginTop: 14, padding: "11px 14px", textAlign: "center", fontWeight: 700, borderRadius: draft.appearance.buttonStyle === "pill" ? 999 : draft.appearance.buttonRadius, background: draft.appearance.buttonStyle === "outline" ? "transparent" : "var(--brand)", color: draft.appearance.buttonStyle === "outline" ? "var(--brand)" : "#fff", border: `1px solid var(--brand)` }}>Pay {money(SAMPLE_ORDER.total_minor)}</div>
                      <p style={{ color: "var(--muted)", fontSize: ".8em", marginTop: 12 }}>Preview only — no payment is created. The hosted page confirms payment only from merchant bank-statement evidence.</p>
                    </section>
                    <aside style={{ background: "var(--surface)", border: `1px ${draft.appearance.borderStyle} var(--border)`, borderRadius: draft.appearance.borderRadius, padding: "var(--gap)" }}>
                      <h3 style={{ margin: "0 0 8px" }}>Order summary</h3>
                      {draft.orderSummary.showItems && SAMPLE_ORDER.items.map((it) => (
                        <div key={it.name} style={{ display: "flex", gap: 8, padding: "6px 0", borderTop: "1px solid var(--border)" }}>
                          {draft.orderSummary.showImages && <span style={{ width: 36, height: 36, borderRadius: 8, background: "rgba(148,163,184,.2)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 700 }}>{it.name.slice(0, 1)}</span>}
                          <div style={{ flex: 1 }}><div style={{ fontWeight: 600 }}>{it.name} × {it.quantity}</div>{draft.orderSummary.showDescriptions && <div style={{ color: "var(--muted)", fontSize: ".8em" }}>{it.description}</div>}</div>
                          <div>{money(it.unit_amount_minor * it.quantity)}</div>
                        </div>
                      ))}
                      {draft.orderSummary.showSubtotal && <div style={{ display: "flex", justifyContent: "space-between", fontSize: ".88em", padding: "3px 0" }}><span>Subtotal</span><span>{money(SAMPLE_ORDER.subtotal_minor)}</span></div>}
                      {draft.orderSummary.showShipping && <div style={{ display: "flex", justifyContent: "space-between", fontSize: ".88em", padding: "3px 0" }}><span>Shipping</span><span>Free</span></div>}
                      {draft.orderSummary.showTax && <div style={{ display: "flex", justifyContent: "space-between", fontSize: ".88em", padding: "3px 0" }}><span>Tax</span><span>{money(SAMPLE_ORDER.tax_minor)}</span></div>}
                      {draft.orderSummary.showTotal && <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, borderTop: "1px solid var(--border)", marginTop: 6, paddingTop: 8 }}><span>Total</span><span>{money(SAMPLE_ORDER.total_minor)}</span></div>}
                      {draft.footer.customMessage && <p style={{ color: "var(--muted)", fontSize: ".8em" }}>{draft.footer.customMessage}</p>}
                      {draft.footer.trustNote && <p style={{ color: "var(--muted)", fontSize: ".8em" }}>{draft.footer.trustNote}</p>}
                      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: ".8em", marginTop: 8 }}>
                        {draft.footer.termsUrl && <a href={draft.footer.termsUrl} target="_blank" rel="noreferrer">Terms</a>}
                        {draft.footer.privacyUrl && <a href={draft.footer.privacyUrl} target="_blank" rel="noreferrer">Privacy</a>}
                      </div>
                    </aside>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <section className="card tb-version-card">
        <div className="tb-version-head">
          <h3>Version history</h3>
          <span>{payload.versions.length} published {payload.versions.length === 1 ? "version" : "versions"} · existing checkout links keep their pinned version</span>
        </div>
        {payload.versions.length === 0 ? <p className="tb-empty">No published theme versions yet. Publish the draft to create version 1.</p> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Version</th><th>Template</th><th>Published</th><th>By</th><th /></tr></thead>
              <tbody>
                {payload.versions.map((v) => (
                  <tr key={v.id}>
                    <td><strong>v{v.versionNumber}</strong>{payload.published?.id === v.id ? <span className="pill pill-green" style={{ marginLeft: 6 }}>published</span> : null}</td>
                    <td>{v.template}</td>
                    <td>{new Date(v.publishedAt).toLocaleString("en-IN")}</td>
                    <td>{v.publishedBy}</td>
                    <td><button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={() => void restore(v.id, v.versionNumber)}>Restore to draft</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
