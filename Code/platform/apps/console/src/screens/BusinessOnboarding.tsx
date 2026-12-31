import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

const BUSINESS_TYPES = [
  ["sole_proprietorship", "Sole proprietorship"], ["partnership", "Partnership"], ["llp", "LLP"],
  ["private_limited", "Private limited company"], ["public_limited", "Public limited company"],
  ["trust", "Trust"], ["society", "Society"], ["other", "Other"],
];
const CATEGORIES = [
  ["ecommerce", "E-commerce / retail"], ["saas", "Software / SaaS"], ["education", "Education"],
  ["healthcare", "Healthcare"], ["travel", "Travel"], ["marketplace", "Marketplace"],
  ["financial_services", "Financial services"], ["other", "Other"],
];
const VOLUMES = [
  ["", "Prefer not to say"], ["under_5l", "Under ₹5 lakh / month"], ["5l_50l", "₹5–50 lakh / month"],
  ["50l_5cr", "₹50 lakh–5 crore / month"], ["above_5cr", "Above ₹5 crore / month"],
];

interface Draft {
  legalName: string; displayName: string; businessType: string; country: string; businessEmail: string;
  phone: string; website: string; addressLine1: string; addressLine2: string; city: string; state: string;
  pincode: string; gstin: string; pan: string; category: string; expectedVolume: string;
}

const EMPTY: Draft = {
  legalName: "", displayName: "", businessType: "private_limited", country: "IN", businessEmail: "",
  phone: "", website: "", addressLine1: "", addressLine2: "", city: "", state: "", pincode: "",
  gstin: "", pan: "", category: "", expectedVolume: "",
};

/** Step 2 of 3: the business form. Draft is saved server-side so a reload or return keeps progress. */
export function BusinessOnboarding() {
  const [form, setForm] = useState<Draft>(EMPTY);
  const [state, setState] = useState<"loading" | "ready" | "expired">("loading");
  const [email, setEmail] = useState("");
  const [save, setSave] = useState<{ kind: "idle" | "saving" | "saved" | "error"; message?: string }>({ kind: "idle" });
  const [create, setCreate] = useState<{ kind: "idle" | "working" | "error"; message?: string; problems?: string[] }>({ kind: "idle" });

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/signup/business", { credentials: "same-origin" });
        if (r.status === 401 || r.status === 404) { setState("expired"); return; }
        const b = (await r.json()) as { email?: string; business?: Partial<Draft> };
        if (b.email) { setEmail(b.email); setForm((f) => ({ ...f, businessEmail: b.email ?? f.businessEmail })); }
        if (b.business) setForm((f) => ({ ...f, ...b.business }));
        setState("ready");
      } catch { setState("expired"); }
    })();
  }, []);

  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm({ ...form, [k]: e.target.value });

  async function putDraft(): Promise<boolean> {
    const r = await fetch("/api/signup/business", { method: "PUT", credentials: "same-origin",
      headers: { "content-type": "application/json" }, body: JSON.stringify(form) });
    const b = (await r.json().catch(() => ({}))) as { message?: string; problems?: string[] };
    if (!r.ok) {
      setSave({ kind: "error", message: b.message ?? "Could not save the draft." });
      setCreate({ kind: "error", message: b.message ?? "Check the form.", problems: b.problems });
      return false;
    }
    setSave({ kind: "saved" });
    return true;
  }

  async function saveDraft() {
    setSave({ kind: "saving" });
    await putDraft();
  }

  async function createWorkspace() {
    setCreate({ kind: "working" });
    setSave({ kind: "idle" });
    if (!(await putDraft())) { setCreate({ kind: "error", message: "Check the highlighted problems." }); return; }
    try {
      const r = await fetch("/api/signup/complete", { method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" }, body: "{}" });
      const b = (await r.json().catch(() => ({}))) as { message?: string; already?: boolean };
      if (!r.ok) { setCreate({ kind: "error", message: b.message ?? "The workspace could not be created." }); return; }
      if (b.already) { window.location.assign("/login"); return; }
      window.location.assign("/get-started?welcome=1");
    } catch {
      setCreate({ kind: "error", message: "The console could not be reached. Your draft is saved." });
    }
  }

  if (state === "loading") return <div className="auth-boot" role="status">Loading your registration…</div>;
  if (state === "expired") {
    return (
      <div className="pw-change">
        <div className="pw-card">
          <div className="auth-card-brand"><span className="auth-mark auth-mark-sm">N</span><span>Nelabs</span></div>
          <h1>Your session has expired</h1>
          <p className="pw-lede">Verify your email again to continue setting up your workspace.</p>
          <p className="pw-foot"><Link to="/signup">Start again</Link> · <Link to="/login">Sign in</Link></p>
        </div>
      </div>
    );
  }

  return (
    <div className="onboard-wrap">
      <header className="onboard-head">
        <div className="auth-brand-top">
          <span className="auth-mark auth-mark-sm">N</span>
          <span className="auth-brand-name"><strong>Nelabs</strong><span>Set up your workspace</span></span>
        </div>
        <ol className="onboard-steps" aria-label="Progress">
          <li className="done">Email verified{email ? ` · ${email}` : ""}</li>
          <li className="current">Business details</li>
          <li>Workspace ready</li>
        </ol>
      </header>
      <main className="onboard-main">
        <form className="panel onboard-card" onSubmit={(e) => { e.preventDefault(); void createWorkspace(); }} noValidate>
          <div className="panel-head">
            <h1>Tell us about your business</h1>
            <span className="caption">Used for your workspace and payment activation later — not for processing payments yet.</span>
          </div>
          {save.kind === "error" && <div className="banner banner-error" role="alert">{save.message}</div>}
          {create.kind === "error" && (
            <div className="banner banner-error" role="alert">
              {create.message}
              {create.problems && create.problems.length > 0 && (
                <ul style={{ margin: "6px 0 0 18px" }}>{create.problems.map((p) => <li key={p}>{p}</li>)}</ul>
              )}
            </div>
          )}
          <div className="form-grid">
            <label>Legal business name *<input value={form.legalName} onChange={set("legalName")} placeholder="Meera Textiles Private Limited" /></label>
            <label>Display name *<input value={form.displayName} onChange={set("displayName")} placeholder="Meera Textiles" /></label>
            <label>Business type *
              <select value={form.businessType} onChange={set("businessType")}>
                {BUSINESS_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label>Country *
              <select value={form.country} onChange={set("country")}>
                <option value="IN">India</option><option value="AE">United Arab Emirates</option>
                <option value="SG">Singapore</option><option value="GB">United Kingdom</option><option value="US">United States</option>
              </select>
            </label>
            <label>Business email *<input type="email" value={form.businessEmail} onChange={set("businessEmail")} /></label>
            <label>Business phone *<input value={form.phone} onChange={set("phone")} placeholder="+91 98765 43210" /></label>
            <label>Website (optional)<input value={form.website} onChange={set("website")} placeholder="https://example.com — a bare domain like nelabs.in is fine" /></label>
            <label>What do you sell? *
              <select value={form.category} onChange={set("category")}>
                <option value="">Choose one</option>
                {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label className="span-2">Registered address — line 1 *<input value={form.addressLine1} onChange={set("addressLine1")} /></label>
            <label className="span-2">Line 2 (optional)<input value={form.addressLine2} onChange={set("addressLine2")} /></label>
            <label>City *<input value={form.city} onChange={set("city")} /></label>
            <label>State *<input value={form.state} onChange={set("state")} /></label>
            <label>PIN code *<input value={form.pincode} onChange={set("pincode")} inputMode="numeric" maxLength={6} /></label>
            <label>Expected monthly volume
              <select value={form.expectedVolume} onChange={set("expectedVolume")}>
                {VOLUMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label>GSTIN (optional — add before payment activation)<input value={form.gstin} onChange={set("gstin")} placeholder="24ABCDE1234F1Z5" maxLength={15} /></label>
            <label>PAN (optional — add before payment activation)<input value={form.pan} onChange={set("pan")} placeholder="ABCDE1234F" maxLength={10} /></label>
          </div>
          <div className="onboard-actions">
            <button className="btn btn-secondary" type="button" onClick={() => void saveDraft()} disabled={save.kind === "saving" || create.kind === "working"}>
              {save.kind === "saving" ? "Saving…" : save.kind === "saved" ? "Draft saved" : "Save draft"}
            </button>
            <button className="btn btn-primary" type="submit" disabled={create.kind === "working"}>
              {create.kind === "working" ? "Creating your workspace…" : "Create workspace"}
            </button>
            <span className="hint">GSTIN and PAN can be left blank now — add them before payment activation. You can come back to this form while your verification is valid (24 hours).</span>
          </div>
        </form>
      </main>
    </div>
  );
}
