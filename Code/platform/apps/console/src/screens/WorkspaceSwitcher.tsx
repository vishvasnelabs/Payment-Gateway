import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getJson, useApi } from "../api.js";

/**
 * The workspace switcher.
 *
 * A person can belong to more than one merchant, so the account card in the sidebar is a control, not a
 * label. Switching asks the platform for a new session in the other workspace; membership is decided
 * there, never here — this component only reports what the server said.
 */

interface Workspace { merchantId: string; name: string; role: string; active: boolean }
interface Payload { data: Workspace[]; current: string; session?: boolean; note?: string }

export function WorkspaceSwitcher({ tenant }: { tenant?: string }) {
  const res = useApi<Payload>("/api/workspaces");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const navigate = useNavigate();

  // Another page can add a workspace (creating a merchant with your own address on it), and the
  // switcher must not keep showing yesterday's list. One event, one reload.
  useEffect(() => {
    const refresh = () => res.reload();
    window.addEventListener("nelabs:workspaces", refresh);
    return () => window.removeEventListener("nelabs:workspaces", refresh);
  }, [res]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const list = res.data?.data ?? [];
  const current = list.find((w) => w.merchantId === res.data?.current);
  const name = current?.name ?? tenant ?? "Workspace";

  async function choose(w: Workspace) {
    if (w.merchantId === res.data?.current) { setOpen(false); return; }
    setBusy(w.merchantId);
    setError(null);
    try {
      await getJson("/api/workspaces/switch", { method: "POST", body: JSON.stringify({ merchantId: w.merchantId }) });
      // A full reload is honest here: every number on the page belonged to the old workspace.
      window.location.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <span className="ws-switch" ref={box}>
      <button type="button" className="account-btn" aria-haspopup="menu" aria-expanded={open}
        aria-label={`Switch workspace — currently ${name}`}
        onClick={() => setOpen((o) => !o)} title="Switch workspace">
        <span className="who">
          <span className="n">{name}</span>
          <span className="e">{list.length > 1 ? `${list.length} workspaces` : "single workspace"}</span>
        </span>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ marginLeft: "auto", color: "#98A2B3" }}>
          <path d="M4 6.5 8 10.5l4-4" />
        </svg>
      </button>

      {open && (
        <div className="ws-pop" role="menu" aria-label="Workspaces">
          <div className="ws-pop-head">Switch workspace</div>
          {res.state === "loading" && <div className="ws-pop-note">Reading workspaces…</div>}
          {res.state === "error" && <div className="ws-pop-note" role="alert">Could not read workspaces: {res.error}</div>}
          {list.map((w) => (
            <button key={w.merchantId} type="button" role="menuitemradio" aria-checked={w.merchantId === res.data?.current}
              className={`ws-row${w.merchantId === res.data?.current ? " is-current" : ""}`}
              disabled={busy !== null || !w.active}
              onClick={() => void choose(w)}>
              <span className="ws-avatar" aria-hidden="true">{w.name.slice(0, 1).toUpperCase()}</span>
              <span className="ws-id">
                <span className="n">{w.name}</span>
                <span className="r">{w.role === "owner" ? "owner" : w.role}{w.active ? "" : " · suspended"}</span>
              </span>
              {w.merchantId === res.data?.current && <span className="ws-check" aria-hidden="true">✓</span>}
              {busy === w.merchantId && <span className="ws-check">…</span>}
            </button>
          ))}
          {error && <div className="ws-pop-note" role="alert">{error}</div>}
          {/* The place you add a workspace is the place you look for one. */}
          <button type="button" className="ws-create" onClick={() => { setOpen(false); navigate("/settings/merchants"); }}>
            <span aria-hidden="true">+</span> Create a workspace
          </button>
          {res.data?.note && <div className="ws-pop-note">{res.data.note}</div>}
        </div>
      )}
    </span>
  );
}
