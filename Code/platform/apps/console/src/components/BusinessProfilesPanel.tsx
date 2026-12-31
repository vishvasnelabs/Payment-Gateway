import { useCallback, useEffect, useState } from "react";

interface Profile { id: string; name: string; description: string; demo: boolean }
interface Payload { source: string; current: string; profiles: Profile[]; note?: string }

export function BusinessProfilesPanel({ live }: { live: boolean }) {
  const [data, setData] = useState<Payload | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/profiles", { credentials: "same-origin" });
      setData(await r.json() as Payload);
    } catch {
      setNote({ kind: "err", text: "Business profiles could not be loaded." });
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function switchTo(id: string) {
    setBusy(true); setNote(null);
    try {
      const r = await fetch("/api/profile", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ id }),
      });
      const body = await r.json() as { error?: string; message?: string };
      if (!r.ok) throw new Error(body.message ?? body.error ?? "Could not switch profile.");
      window.location.reload();
    } catch (e) {
      setNote({ kind: "err", text: e instanceof Error ? e.message : "Could not switch profile." });
      setBusy(false);
    }
  }

  async function createProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true); setNote(null);
    try {
      const r = await fetch("/api/profiles", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ name: name.trim() }),
      });
      const body = await r.json() as { error?: string; message?: string };
      if (!r.ok) throw new Error(body.message ?? body.error ?? "Could not create profile.");
      setName(""); setNote({ kind: "ok", text: "Business profile created. Switch to it to create payments under it." });
      await load();
    } catch (err) {
      setNote({ kind: "err", text: err instanceof Error ? err.message : "Could not create profile." });
    } finally { setBusy(false); }
  }

  async function archiveProfile(id: string, displayName: string) {
    if (busy) return;
    setBusy(true); setNote(null);
    try {
      const r = await fetch(`/api/profiles/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" });
      const body = await r.json() as { error?: string; message?: string };
      if (!r.ok) throw new Error(body.message ?? body.error ?? "Could not archive profile.");
      if (data?.current === id) {
        await fetch("/api/profile", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: "default" }) });
      }
      setNote({ kind: "ok", text: `"${displayName}" archived. Its payments and history are kept.` });
      await load();
    } catch (err) {
      setNote({ kind: "err", text: err instanceof Error ? err.message : "Could not archive profile." });
    } finally { setBusy(false); }
  }

  return (
    <section className="card" aria-label="Business profiles" style={{ marginTop: 16 }}>
      <h2 style={{ marginTop: 0 }}>Business profiles</h2>
      <p className="hint">
        Separate business names with separate live ledger views. Payments created while a profile is selected are
        attributed to it; historical and API-created payments remain in Default profile.
      </p>
      {!live && <p className="hint"><strong>Demo profiles are examples.</strong> Creating or archiving live profiles is available in Live mode only.</p>}
      {data && (
        <div className="table-wrap" style={{ marginTop: 8 }}>
          <table className="table">
            <thead><tr><th>Profile</th><th>Status</th><th>Scope</th><th /></tr></thead>
            <tbody>
              {data.profiles.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.name}</strong><div className="hint mono">{p.id}</div></td>
                  <td>{data.current === p.id ? <span className="pill pill-green">current</span> : <span className="hint">available</span>}</td>
                  <td className="hint">{p.description}</td>
                  <td className="row" style={{ gap: 6, justifyContent: "flex-end" }}>
                    {data.current !== p.id && (
                      <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void switchTo(p.id)}>Switch</button>
                    )}
                    {live && p.id !== "default" && (
                      <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void archiveProfile(p.id, p.name)}>Archive</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {live && (
        <form onSubmit={(e) => { void createProfile(e); }} className="row" style={{ gap: 8, marginTop: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
          <label className="field" style={{ flex: "1 1 240px" }}>New business profile name
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60}
              placeholder="e.g. Kapi & Co. Store" />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy || name.trim().length < 2}>
            {busy ? "Saving…" : "Create profile"}
          </button>
        </form>
      )}
      {data?.note && <p className="hint" style={{ marginBottom: 0 }}>{data.note}</p>}
      {note && <p className="hint" role={note.kind === "ok" ? "status" : "alert"}
        style={{ marginBottom: 0, color: note.kind === "err" ? "var(--colour-danger)" : "var(--colour-success)" }}>{note.text}</p>}
    </section>
  );
}
