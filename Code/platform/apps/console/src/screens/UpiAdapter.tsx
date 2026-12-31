import { useRef, useState } from "react";
import { useApi, getJson, type Meta } from "../api.js";
import { Link } from "react-router-dom";
import { useCan } from "../auth.js";
import { LoadingState, ErrorState, SourceBadge, timestamp, relative, money } from "../components.js";
import { BankStatementEvidencePanel } from "../components/BankStatementEvidencePanel.js";

/**
 * Get paid by UPI — manage the merchant's own UPI IDs.
 *
 * Money lands in the merchant's own VPA — Nelabs never holds or pools funds, so this page
 * registers *their* UPI IDs with an evidence reference, manages pause / default / limits and
 * keeps the technical connector/verifier state in Advanced.
 *
 * Collecting a payment lives on Take a payment (/checkout): the own-UPI QR request, signed
 * share page and hosted links. This page links there instead of keeping a second mini-form.
 */

interface Capability {
  connector: string;
  collect: boolean;
  intent: boolean;
  qr: boolean;
  note: string;
}

interface Vpa {
  id: string;
  vpa: string;
  label: string;
  holderName: string;
  evidenceKind: "provider_letter" | "merchant_authorisation" | "bank_statement" | "provider_verification";
  evidenceRef: string;
  status: "active" | "revoked";
  createdAt: string;
  revokedAt: string | null;
  /** Operational: is this account taking money today. Separate from the evidence behind it. */
  accepting?: boolean;
  isDefault?: boolean;
  dailyLimitMinor?: number | null;
  usedTodayMinor?: number;
}

const EVIDENCE_LABEL: Record<string, string> = {
  provider_letter: "Provider letter",
  merchant_authorisation: "Merchant authorisation",
  bank_statement: "Bank statement",
  provider_verification: "Provider verification",
};

interface Payload {
  source: "live" | "demo";
  generatedAt: string;
  capabilities: Capability[];

  verifiers: Array<{ id: string; label: string; automated: boolean; note: string }>;
  note: string;
}

interface Verifier {
  id: string; label: string; automated: boolean; configured: boolean; implemented?: boolean;
  needs: string; note: string;
}

interface VerifPayment {
  id: string; amount: number; status: string; method?: string; provider?: string;
  reference?: string; createdAt?: string; vpa?: string; payee?: string;
}
interface VerifClaim {
  id: string; payment_id: string; utr: string; submitted_by: string; submitted_at: string;
  outcome?: string; payment_status?: string | null; amount?: number | null; attempts?: number;
  reused_on?: string[]; review?: { verdict: string; verifier: string; detail?: string } | null;
}
interface VerifResolution {
  id: string; paymentId?: string; payment_id?: string; claimId?: string; claim_id?: string;
  action?: string; outcome?: string; reason?: string; actor?: string;
  evidenceRef?: string; evidence_ref?: string; createdAt?: string; created_at?: string;
  fromStatus?: string; toStatus?: string; from_status?: string; to_status?: string;
}
interface VerificationPayload { source?: string; payments: VerifPayment[]; claims: VerifClaim[]; resolutions: VerifResolution[] }

const VERDICT_LABEL: Record<string, string> = {
  verified: "provider confirms",
  not_found: "provider says no",
  ambiguous: "no verdict",
  not_configured: "no verifier",
  unreachable: "provider silent",
};

const YES = <span className="tag ok">Yes</span>;
const NO = <span className="tag quiet">No</span>;
const MANUAL_WORDING: Record<string, string> = { mark_paid: "MARK PAID", approve_utr: "APPROVE UTR", reject_utr: "REJECT UTR" };
const MANUAL_TITLE: Record<string, string> = { mark_paid: "Mark paid manually", approve_utr: "Approve UTR", reject_utr: "Reject UTR" };
function newManualKey(): string {
  const c = globalThis.crypto;
  return c && "randomUUID" in c ? c.randomUUID() : "mres_" + Math.random().toString(36).slice(2) + Date.now().toString(36);
}
const PAYMENT_STATE_LABEL: Record<string, string> = {
  CREATED: "Awaiting payment", REQUIRES_ACTION: "Action required", PROCESSING: "Processing",
  PENDING_VERIFICATION: "Pending verification", SUCCEEDED: "Paid", FAILED: "Failed", REVERSED: "Reversed",
};
const PAYMENT_STATE_TONE: Record<string, string> = {
  CREATED: "warn", REQUIRES_ACTION: "warn", PROCESSING: "quiet", PENDING_VERIFICATION: "quiet",
  SUCCEEDED: "ok", FAILED: "bad", REVERSED: "bad",
};
const stateLabel = (status: string) => PAYMENT_STATE_LABEL[status] ?? status;
const stateTone = (status: string) => PAYMENT_STATE_TONE[status] ?? "quiet";

export function UpiAdapter({ meta }: { meta: Meta | null }) {
  const res = useApi<Payload>("/api/upi-adapter");
  const vpas = useApi<{ vpas: Vpa[]; unsupported?: boolean; reason?: string }>("/api/upi/vpas");
  const verifiers = useApi<{ data: Verifier[]; automated_configured: number; note: string }>("/api/upi/verifiers");
  const heartbeat = useApi<{ owed: number; escalated: number; configured?: number; note: string }>("/api/upi/heartbeat");
  const connections = useApi<{ source?: string; data: Array<{ id: string; provider: string; accountRef: string; env: string;
    methods: string[]; verifierId: string | null; verifiedAt: string; expiresOn: string; state: string }> }>(
    "/api/upi/connections");
  const settings = useApi<{ source?: string; auto_switch: boolean }>("/api/upi/settings");
  const verification = useApi<VerificationPayload>("/api/upi/verification");
  const canOverride = useCan("payment:override");
  const canManageUpi = useCan("permission:manage");
  const [switchBusy, setSwitchBusy] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  type ManualModal = { paymentId: string; action: "mark_paid" | "approve_utr" | "reject_utr"; claimId?: string; utr?: string; status?: string; };
  const [manual, setManual] = useState<ManualModal | null>(null);
  const [manualReason, setManualReason] = useState("");
  const [manualEvidenceKind, setManualEvidenceKind] = useState("bank_statement");
  const [manualEvidenceRef, setManualEvidenceRef] = useState("");
  const [manualConfirm, setManualConfirm] = useState("");
  const [manualBusy, setManualBusy] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualNote, setManualNote] = useState<string | null>(null);
  const manualKeyRef = useRef<string>(newManualKey());
  const [checking, setChecking] = useState<string | null>(null);
  const [verifierNote, setVerifierNote] = useState<string | null>(null);
  // The first configured automated verifier, if any: what "Check" would ask.
  const automatedReady = verifiers.data?.data.find((v) => v.automated && v.configured)?.id ?? null;

  async function askVerifier(claimId: string, verifierId: string) {
    setChecking(claimId);
    try {
      const out = await getJson<{ verdict: string; detail: string }>(`/api/upi/utr-claims/${encodeURIComponent(claimId)}/recheck`, {
        method: "POST", body: JSON.stringify({ verifier: verifierId }),
      });
      setVerifierNote(`${VERDICT_LABEL[out.verdict] ?? out.verdict} — ${out.detail || "No detail given"}. Payment status is unchanged; a verdict is evidence.`);
      verification.reload();
    } catch (e) {
      setVerifierNote(`Could not ask a verifier: ${(e as Error).message}. Payment status is unchanged.`);
    } finally {
      setChecking(null);
    }
  }

  async function toggleAutoSwitch(next: boolean) {
    setSwitchBusy(true); setSwitchError(null);
    try {
      await getJson("/api/upi/settings", { method: "PATCH", body: JSON.stringify({ auto_switch: next }) });
      settings.reload();
    } catch (e) {
      setSwitchError((e as Error).message);
    } finally { setSwitchBusy(false); }
  }

  function openManual(paymentId: string, action: "mark_paid" | "approve_utr" | "reject_utr", claimId?: string, utr?: string, status?: string) {
    setManual({ paymentId, action, ...(claimId ? { claimId } : {}), ...(utr ? { utr } : {}), ...(status ? { status } : {}) });
    setManualReason(""); setManualEvidenceKind("bank_statement"); setManualEvidenceRef(""); setManualConfirm(""); setManualError(null);
    manualKeyRef.current = newManualKey();
  }

  async function submitManual(e: React.FormEvent) {
    e.preventDefault();
    if (!manual || manualBusy) return;
    setManualBusy(true); setManualError(null);
    try {
      const out = await getJson<{ label?: string; status?: string; status_unchanged?: boolean }>(
        `/api/payments/${encodeURIComponent(manual.paymentId)}/manual-resolution`, {
          method: "POST",
          headers: { "Idempotency-Key": manualKeyRef.current },
          body: JSON.stringify({
            action: manual.action,
            ...(manual.claimId ? { claim_id: manual.claimId } : {}),
            ...(manual.utr ? { utr: manual.utr } : {}),
            reason: manualReason,
            evidence_kind: manualEvidenceKind,
            evidence_ref: manualEvidenceRef,
            confirmation: manualConfirm,
          }),
        });
      setManualNote(out.status_unchanged
        ? "UTR claim rejected. Payment status is unchanged."
        : `Payment ${manual.paymentId} ${out.status ?? "SUCCEEDED"} — labelled Manually marked paid; evidence and actor recorded.`);
      setManual(null);
      verification.reload();
    } catch (err) {
      setManualError((err as Error).message);
    } finally { setManualBusy(false); }
  }
  /** The three switches write straight through; the list reloads so the screen cannot drift. */
  async function patchVpa(id: string, patch: Record<string, unknown>) {
    try {
      await getJson(`/api/upi/vpas/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });
      vpas.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  /** Rotate: a new key is verified before it replaces the old evidence. Nothing changes if it fails. */
  async function rotateKey(c: { id: string; provider: string }) {
    const keyId = window.prompt(`New key id for ${c.provider}`, "");
    if (!keyId) return;
    const keySecret = window.prompt("New key secret (used once, not stored)", "");
    if (!keySecret) return;
    try {
      await getJson(`/api/upi/connections/${encodeURIComponent(c.id)}`, {
        method: "PATCH", body: JSON.stringify({ key_id: keyId, key_secret: keySecret }),
      });
      connections.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  /** Revoke: retires the permissions this connection granted, and keeps the row as history. */
  async function revokeConnection(c: { id: string; provider: string }) {
    if (!window.confirm(`Revoke the ${c.provider} connection? The permission it granted stops authorising immediately.`)) return;
    try {
      await getJson(`/api/upi/connections/${encodeURIComponent(c.id)}`, { method: "DELETE" });
      connections.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function setLimit(id: string, current: number | null) {
    const answer = window.prompt("Daily limit in rupees (blank to remove)", current ? String(current / 100) : "");
    if (answer === null) return;
    const rupees = Number(answer);
    if (answer.trim() === "") return void patchVpa(id, { daily_limit_minor: null });
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setError("The limit must be a positive amount.");
      return;
    }
    void patchVpa(id, { daily_limit_minor: Math.round(rupees * 100) });
  }

  const [vpa, setVpa] = useState("");
  const [label, setLabel] = useState("");
  const [holderName, setHolderName] = useState("");
  const [evidenceKind, setEvidenceKind] = useState("bank_statement");
  const [evidenceRef, setEvidenceRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null); setNote(null);
    try {
      await getJson("/api/upi/vpas", {
        method: "POST",
        body: JSON.stringify({ vpa, label, holder_name: holderName, evidence_kind: evidenceKind, evidence_ref: evidenceRef }),
      });
      setNote(`${vpa} added with ${EVIDENCE_LABEL[evidenceKind] ?? evidenceKind}. Reference recorded — not independently verified.`);
      setVpa(""); setLabel(""); setHolderName(""); setEvidenceRef("");
      vpas.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setError(null);
    try {
      await getJson(`/api/upi/vpas/${encodeURIComponent(id)}`, { method: "DELETE" });
      vpas.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (res.state === "loading") return <div className="upi-page"><div className="card upi-state-card"><LoadingState rows={4} label="Loading UPI collections…" /></div></div>;
  if (res.state === "error") {
    return <div className="upi-page"><div className="card upi-state-card"><ErrorState title="We could not load UPI collections" message={res.error ?? "unknown error"} onRetry={res.reload} /></div></div>;
  }
  const d = res.data!;
  const registered = vpas.data?.vpas ?? [];
  const idsReady = vpas.state !== "loading" && vpas.state !== "error" && vpas.data !== null;
  const verificationReady = verification.state !== "loading" && verification.state !== "error" && verification.data !== null;
  const activeIds = idsReady ? registered.filter((a) => a.status === "active").length : null;
  const todayTotalMinor = idsReady ? registered.reduce((sum, a) => sum + (a.usedTodayMinor ?? 0), 0) : null;
  const pendingPayments = verificationReady ? (verification.data?.payments ?? []) : [];
  const verificationClaims = verificationReady ? (verification.data?.claims ?? []) : [];
  const pendingCount = verificationReady ? pendingPayments.length : null;
  const claimsCount = verificationReady ? verificationClaims.length : null;
  const idsMeta = idsReady ? `of ${registered.length} registered` : vpas.state === "loading" ? "Loading…" : "Unavailable";
  const verificationMeta = verificationReady
    ? pendingCount === 0
      ? (claimsCount ? `${claimsCount} UTR claim${claimsCount === 1 ? "" : "s"} to review` : "Nothing awaiting review")
      : `${pendingCount} payment${pendingCount === 1 ? "" : "s"} awaiting${claimsCount ? ` · ${claimsCount} UTR claim${claimsCount === 1 ? "" : "s"}` : ""}`
    : verification.state === "loading" ? "Loading…" : "Unavailable";

  return (
    <div className="upi-page">
      {meta?.source === "demo" && (
        <div className="banner banner-info upi-demo-note" role="note">
          <span className="upi-note-icon" aria-hidden="true">i</span>
          <div><strong>Demo UPI collections.</strong> Accounts added here are simulated; no request reaches a bank or a payment provider.</div>
        </div>
      )}

      <header className="upi-hero">
        <div className="upi-hero-main">
          <h1>Get paid by UPI</h1>
          <p className="upi-hero-sub">
            Collect directly to your own UPI ID. Money goes to your bank; Nelabs never holds it.
          </p>
          <div className="upi-hero-actions">
            <Link className="btn btn-primary upi-cta" to="/checkout">
              Take a payment <span aria-hidden="true">→</span>
            </Link>
            <span className="upi-hero-note"><span aria-hidden="true">✓</span> Direct settlement · No funds held</span>
          </div>
        </div>
        <div className="upi-stats" aria-label="UPI collections at a glance">
          <div className="upi-stat">
            <span className="upi-stat-label">Active UPI IDs</span>
            <strong className="upi-stat-value">{activeIds === null ? "—" : activeIds}</strong>
            <span className="upi-stat-meta">{idsMeta}</span>
          </div>
          <div className="upi-stat">
            <span className="upi-stat-label">Collections today</span>
            <strong className="upi-stat-value">{todayTotalMinor === null ? "—" : money(todayTotalMinor)}</strong>
            <span className="upi-stat-meta">Across your UPI IDs</span>
          </div>
          <div className="upi-stat upi-stat-attention">
            <span className="upi-stat-label">Verification</span>
            <strong className="upi-stat-value">{pendingCount === null ? "—" : pendingCount}</strong>
            <span className="upi-stat-meta">{verificationMeta}</span>
          </div>
        </div>
      </header>

      {error && <div className="banner banner-warn upi-alert" role="alert">{error}</div>}
      {manualNote && <div className="banner banner-info upi-alert" role="status">{manualNote}</div>}

      <details className="panel advanced-panel upi-advanced">
        <summary>
          <span className="upi-adv-icon" aria-hidden="true">
            <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M10 2.5 3.5 5.5v4.4c0 3.6 2.7 6.2 6.5 7.6 3.8-1.4 6.5-4 6.5-7.6V5.5L10 2.5Z" />
              <path d="m7.3 10 1.9 1.9 3.5-3.8" />
            </svg>
          </span>
          <span className="upi-adv-copy">
            <span className="upi-adv-title">Advanced — automated UPI connections and verifiers</span>
            <span className="upi-adv-sub">Provider capabilities, connected accounts and verifier readiness</span>
          </span>
          <span className="upi-adv-chevron" aria-hidden="true">⌄</span>
        </summary>
        <div className="upi-adv-body">
          <div className="panel-head" style={{ marginBottom: 10 }}>
            <h2>Providers that can take UPI</h2>
            <span className="caption">
              {d.source === "live" ? "from your live account" : "sandbox data"}
              {" · "}
              <Link to="/connectors/upi-adapter/connect">Connect a provider</Link>
            </span>
          </div>
          <div className="table-wrap">
            <table className="ref">
              <thead>
                <tr><th>Provider</th><th>Collect</th><th>Intent</th><th>QR</th><th>Connection</th><th>What it can do here</th><th>Action</th></tr>
              </thead>
              <tbody>
                {d.capabilities.map((c) => {
                  // A connector id and a connection's provider are not the same vocabulary
                  // (`phonepe` vs `phonepe_pg`), so match on the family and show the account that matched.
                  const linked = (connections.data?.data ?? []).filter((x) =>
                    x.state !== "revoked" && (x.provider.startsWith(c.connector) || c.connector.startsWith(x.provider)));
                  return (
                    <tr key={c.connector}>
                      <td className="mono">{c.connector}</td>
                      <td>{c.collect ? YES : NO}</td>
                      <td>{c.intent ? YES : NO}</td>
                      <td>{c.qr ? YES : NO}</td>
                      <td>
                        {linked.length === 0
                          ? <span className="tag quiet">not connected</span>
                          : <span className="tag ok" title={`${linked[0]!.accountRef} · expires ${linked[0]!.expiresOn}`}>
                              connected · {linked[0]!.provider} · {linked[0]!.env}
                            </span>}
                      </td>
                      <td className="muted">{c.note}</td>
                      <td style={{ textAlign: "right" }}>
                        <Link className="link-btn" to="/connectors/upi-adapter/connect">
                          {linked.length === 0 ? "Connect" : "Re-verify"}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="hint" style={{ margin: "10px 0 18px" }}>
            Collect works with your current providers. Intent and QR need a provider that supports them, so they stay
            unavailable until one is connected.
          </p>

          <div className="panel-head" style={{ marginBottom: 10 }}>
            <h2>Connections, and what can verify them</h2>
            <span className="caption">
              {verifiers.data ? `${verifiers.data.automated_configured} automated with credentials` : ""}
              {connections.data ? ` · ${(connections.data.data ?? []).filter((c) => c.verifierId && c.state === "connected").length} bound by connections` : ""}
              {" · "}
              <Link to="/connectors/upi-adapter/connect">Connect a UPI capability</Link>
            </span>
          </div>
          {verifiers.state === "loading" && <LoadingState rows={3} label="Checking verifiers…" />}
          {verifiers.state === "error" && (
            <ErrorState title="We could not read the verifier state" message={verifiers.error ?? "unknown error"}
              onRetry={() => verifiers.reload()} />
          )}
          {connections.data && (connections.data.data ?? []).length > 0 && (
            <div className="table-wrap" style={{ marginBottom: 12 }}>
              <table className="ref">
                <thead><tr><th>Connection</th><th>Account</th><th>Env</th><th>Can create</th><th>Bound verifier</th><th>Verified</th><th>State</th><th>Action</th></tr></thead>
                <tbody>
                  {(connections.data.data ?? []).map((c) => (
                    <tr key={c.id}>
                      <td>{c.provider}</td>
                      <td className="mono">{c.accountRef}</td>
                      <td>{c.env}</td>
                      <td className="muted">{(c.methods ?? []).join(", ") || "—"}</td>
                      <td>{c.verifierId
                        ? <span className="tag quiet" title="Declared by this connection. It answers only once its credentials are configured.">
                            {c.verifierId} · declared
                          </span>
                        : <span className="muted">none</span>}</td>
                      <td className="muted">{timestamp(c.verifiedAt)} · expires {c.expiresOn}</td>
                      <td>{c.state === "connected"
                        ? <span className="tag ok">connected</span>
                        : <span className="tag quiet">{c.state}</span>}</td>
                      <td>
                        {c.state === "connected" ? (
                          <span style={{ display: "inline-flex", gap: 6 }}>
                            <button type="button" className="link-btn" onClick={() => void rotateKey(c)}>Rotate key</button>
                            <button type="button" className="link-btn" onClick={() => void revokeConnection(c)}>Revoke</button>
                          </span>
                        ) : <span className="muted">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {connections.data && (connections.data.data ?? []).some((c) => c.verifierId) && (
            <p className="hint" style={{ margin: "0 0 10px" }}>
              A connection can declare which verifier answers for it; the verifier still needs credentials
              before it can answer anything.
            </p>
          )}
          {verifiers.data && (
            <>
              <div className="table-wrap">
                <table className="ref">
                  <thead><tr><th>Verifier</th><th>Kind</th><th>Adapter built</th><th>State</th><th>Needs</th></tr></thead>
                  <tbody>
                    {(verifiers.data.data ?? []).map((v) => (
                      <tr key={v.id}>
                        <td>{v.label}<span className="muted" style={{ display: "block", fontSize: 12 }}>{v.note}</span></td>
                        <td>{v.automated ? "Automated" : "Human"}</td>
                        <td>{v.implemented
                          ? <span className="tag ok" title="The adapter is written and tested; it answers only when credentials exist.">Implemented</span>
                          : <span className="tag quiet">—</span>}</td>
                        <td>{v.configured
                          ? <span className="tag ok">Configured</span>
                          : <span className="tag quiet">Not configured</span>}</td>
                        <td className="muted">{v.configured ? "—" : v.needs}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="hint" style={{ margin: "10px 0 8px" }}>{verifiers.data.note}</p>
              {heartbeat.data && (
                <p className="hint" style={{ margin: "0 0 8px" }}>
                  Worker: {heartbeat.data.owed} owed · {heartbeat.data.escalated} escalated
                  {typeof heartbeat.data.configured === "number" ? ` · ${heartbeat.data.configured} automated configured` : ""}
                  {" — "}{heartbeat.data.note}
                </p>
              )}
            </>
          )}
          <p className="hint" style={{ margin: "0" }}>
            {d.note} A UTR is evidence, not proof: it never moves a payment to SUCCEEDED on its own.
            {verification.data && (verification.data.claims ?? []).length === 0 && (verification.data.payments ?? []).length === 0
              ? " UTR verification appears after the first UPI payment." : ""}
          </p>
        </div>
      </details>

      <section className="panel upi-panel upi-ids-panel">
        <div className="panel-head upi-panel-head">
          <div>
            <h2>Your UPI IDs</h2>
            <p className="upi-panel-sub">Where customers pay you directly. Each ID keeps its own evidence reference, daily limit and accepting state.</p>
          </div>
          <span className="upi-count-badge">{registered.length} registered</span>
        </div>

        {note && <div className="banner banner-info upi-inline-note" role="status">{note}</div>}

        {vpas.state === "loading" && <LoadingState rows={3} label="Loading UPI IDs…" />}
        {vpas.state === "error" && <ErrorState title="We could not read the UPI IDs" message={vpas.error ?? "unknown error"} onRetry={vpas.reload} />}
        {vpas.data?.unsupported && (
          <p className="empty-note">{vpas.data.reason}</p>
        )}

        {vpas.data && registered.length === 0 ? (
          <div className="upi-empty">
            <span className="upi-empty-icon" aria-hidden="true">@</span>
            <div>
              <strong>No UPI ID yet</strong>
              <p>Add the UPI ID where you want customers to pay you, and note what proves it is yours. A UPI ID needs an evidence reference before it can create a payment request.</p>
            </div>
          </div>
        ) : vpas.data ? (
          <div className="table-wrap upi-table-wrap upi-responsive-table">
            <table className="ref acct-table upi-data-table upi-ids-table">
              <thead>
                <tr>
                  <th>UPI ID</th><th>Today / limit</th><th>Evidence</th>
                  <th>State</th><th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {registered.map((a) => {
                  const limitPct = a.dailyLimitMinor && a.dailyLimitMinor > 0
                    ? Math.min(100, Math.round(((a.usedTodayMinor ?? 0) / a.dailyLimitMinor) * 100)) : null;
                  return (
                    <tr key={a.id}>
                      <td data-label="UPI ID" className="mono upi-id-cell"
                        title={`${EVIDENCE_LABEL[a.evidenceKind] ?? a.evidenceKind} · ${a.evidenceRef}`}>
                        <span className="upi-id-line">
                          <span className="upi-id-value">{a.vpa}</span>
                          {a.isDefault && <span className="tag ok upi-default-badge">default</span>}
                        </span>
                        {a.label && <span className="upi-id-label">{a.label}</span>}
                      </td>
                      <td data-label="Today / limit" className="upi-limit-cell"
                        title="Today's takings, derived from the payments attributed to this account">
                        <div className="upi-cell-stack">
                          <span className="upi-limit-figures">
                            <span className="mono upi-limit-used">{money(a.usedTodayMinor ?? 0)}</span>
                            <span className="acct-sub">
                              {a.dailyLimitMinor ? `of ${money(a.dailyLimitMinor)}` : "No limit"}
                              {(a.dailyLimitMinor ?? 0) > 0 && (a.usedTodayMinor ?? 0) >= (a.dailyLimitMinor ?? 0) && (
                                <span className="tag warn upi-full-tag">full</span>
                              )}
                            </span>
                          </span>
                          {limitPct !== null && (
                            <span className="upi-meter" aria-hidden="true">
                              <span className={`upi-meter-fill${limitPct >= 100 ? " is-full" : ""}`} style={{ width: `${limitPct}%` }} />
                            </span>
                          )}
                        </div>
                      </td>
                      <td data-label="Evidence" className="upi-evidence-cell">
                        <div className="upi-cell-stack">
                          <span className="upi-evidence-kind">{EVIDENCE_LABEL[a.evidenceKind] ?? a.evidenceKind}</span>
                          <span className="mono acct-sub upi-evidence-ref" title={a.evidenceRef}>{a.evidenceRef}</span>
                        </div>
                      </td>
                      <td data-label="State">
                        <span className={`tag upi-state-tag ${a.status !== "active" ? "quiet" : a.accepting ? "ok" : "warn"}`}
                          title={a.revokedAt ?? undefined}>
                          <span className="upi-status-dot" aria-hidden="true" />
                          {a.status === "active" ? (a.accepting ? "Accepting" : "Paused") : "Revoked"}
                        </span>
                      </td>
                      <td data-label="Actions" className="upi-actions-cell">
                        {a.status === "active" ? (
                          <span className="acct-actions upi-row-actions">
                            <button type="button" className="upi-action-btn"
                              onClick={() => void patchVpa(a.id, { accepting: !a.accepting })}>
                              {a.accepting ? "Pause" : "Resume"}
                            </button>
                            {!a.isDefault && (
                              <button type="button" className="upi-action-btn"
                                title="Make this the account new payments land on"
                                onClick={() => void patchVpa(a.id, { is_default: true })}>
                                Default
                              </button>
                            )}
                            <button type="button" className="upi-action-btn"
                              title="Set or clear a daily cap for this account"
                              onClick={() => void setLimit(a.id, a.dailyLimitMinor ?? null)}>
                              Limit
                            </button>
                            <button type="button" className="upi-action-btn danger"
                              title="Revoke this UPI ID and its evidence"
                              onClick={() => void revoke(a.id)}>Revoke</button>
                          </span>
                        ) : <span className="muted">—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        <div className="upi-subsection upi-switch-block">
          <div className="upi-subhead-row">
            <div>
              <h3 className="upi-subhead">Auto-switch UPI ID</h3>
              <p className="upi-subtext">
                When the chosen or default UPI ID is paused, revoked, lacks evidence, or is at its daily
                limit, use the next accepting evidenced UPI ID with capacity for a new request only.
                Take a payment stays unchanged. Existing payments and QR codes never switch.
              </p>
            </div>
            <label className="upi-switch-row">
              <input type="checkbox" role="switch" aria-label="Auto-switch UPI ID"
                checked={settings.data?.auto_switch === true}
                disabled={!canManageUpi || switchBusy || settings.state === "loading"}
                onChange={(e) => void toggleAutoSwitch(e.target.checked)} />
              <span className="upi-switch-state">{switchBusy ? "Saving…" : settings.state === "loading" ? "Loading…" : settings.data?.auto_switch ? "On" : "Off"}</span>
            </label>
          </div>
          {settings.state === "error" && (
            <p className="upi-inline-error" role="alert">Could not load auto-switch setting: {settings.error}</p>
          )}
          {switchError && <p className="upi-inline-error" role="alert">{switchError}</p>}
        </div>

        <div className="upi-subsection upi-add-block">
          <div className="upi-subhead-row">
            <div>
              <h3 className="upi-subhead">Add a UPI ID</h3>
              <p className="upi-subtext">Register another account where customers can pay you directly. A saved reference is enough to start; Nelabs does not verify it by itself.</p>
            </div>
          </div>
          <form className="acct-register upi-register" onSubmit={add}>
            <div className="field">
              <label htmlFor="upi-vpa">UPI ID</label>
              <input id="upi-vpa" value={vpa} onChange={(e) => setVpa(e.target.value)} placeholder="name@bank" required />
            </div>
            <div className="field">
              <label htmlFor="upi-holder">Name customers see</label>
              <input id="upi-holder" value={holderName} onChange={(e) => setHolderName(e.target.value)}
                placeholder="Name on the UPI account" />
            </div>
            <div className="field">
              <label htmlFor="upi-label">Nickname</label>
              <input id="upi-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Main collection" />
            </div>
            <div className="field">
              <label htmlFor="upi-evidence-kind">What proves this UPI ID is yours?</label>
              <select id="upi-evidence-kind" value={evidenceKind} onChange={(e) => setEvidenceKind(e.target.value)}>
                {Object.entries(EVIDENCE_LABEL).map(([id, text]) => <option key={id} value={id}>{text}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="upi-evidence-ref">Reference</label>
              <input id="upi-evidence-ref" value={evidenceRef} onChange={(e) => setEvidenceRef(e.target.value)}
                placeholder="HDFC statement Dec 2026" required />
            </div>
            <div className="actions">
              <button className="btn btn-primary upi-add-btn" type="submit"
                disabled={busy || !vpa.trim() || evidenceRef.trim().length < 3}>
                {busy ? "Adding…" : "Add UPI ID"}
              </button>
            </div>
          </form>
          <p className="upi-form-note">
            No document is uploaded. Only the proof type and reference text are saved, so Nelabs records your
            reference — it does not verify it by itself.
          </p>
        </div>
      </section>

      <section className="panel upi-panel upi-verification-panel" aria-label="Verification">
        <div className="panel-head upi-panel-head">
          <div>
            <h2>Verification</h2>
            <p className="upi-panel-sub">Confirm UPI payments against your bank statement. A UTR is evidence, not proof; only an explicit manual resolution marks a payment paid.</p>
          </div>
          <div className="upi-panel-badges" aria-label="Verification counts">
            {verificationReady ? (
              <>
                <span className="upi-count-chip">{pendingCount} awaiting</span>
                <span className="upi-count-chip">{claimsCount} UTR claim{claimsCount === 1 ? "" : "s"}</span>
              </>
            ) : verification.state === "loading" ? (
              <span className="upi-count-chip">Loading…</span>
            ) : null}
          </div>
        </div>
        {verifierNote && (
          <p className="upi-verifier-note" role="status">{verifierNote}</p>
        )}
        {verification.state === "loading" && <LoadingState rows={3} label="Loading verification work…" />}
        {verification.state === "error" && (
          <ErrorState title="We could not load the verification worklist" message={verification.error ?? "unknown error"}
            onRetry={verification.reload} />
        )}
        {verification.data && (
          <>
            <div className="upi-verif-group">
              <div className="upi-subhead-row">
                <div>
                  <h3 className="upi-subhead">Payments awaiting verification</h3>
                  <p className="upi-subtext">Payments that need a bank statement or provider confirmation before they are marked paid.</p>
                </div>
              </div>
              {pendingPayments.length === 0 ? (
                <div className="upi-empty-inline">
                  <span className="upi-status-dot" aria-hidden="true" />
                  No UPI payments are waiting for verification.
                </div>
              ) : (
                <div className="table-wrap upi-table-wrap upi-responsive-table">
                  <table className="ref upi-data-table upi-verification-table">
                    <thead><tr><th>Payment</th><th>Amount</th><th>Reference / UPI ID</th><th>State</th><th>Created</th><th>Actions</th></tr></thead>
                    <tbody>
                      {pendingPayments.map((p) => (
                        <tr key={p.id}>
                          <td data-label="Payment"><Link className="mono upi-payment-link" to={`/payments/${encodeURIComponent(p.id)}`}>{p.id}</Link></td>
                          <td data-label="Amount" className="num upi-amount-cell">{money(Number(p.amount ?? 0))}</td>
                          <td data-label="Reference / UPI ID">
                            <div className="upi-cell-stack">
                              <span className="upi-ref-text">{p.reference || "—"}</span>
                              {p.vpa ? <span className="mono upi-vpa-sub">{p.vpa}</span> : null}
                            </div>
                          </td>
                          <td data-label="State">
                            <span className={`tag upi-state-tag ${stateTone(p.status)}`} title={p.status}>
                              <span className="upi-status-dot" aria-hidden="true" />
                              {stateLabel(p.status)}
                            </span>
                          </td>
                          <td data-label="Created" className="muted upi-time-cell"
                            title={p.createdAt ? timestamp(p.createdAt) : ""}>{relative(p.createdAt ?? "")}</td>
                          <td data-label="Actions" className="upi-actions-cell">
                            <span className="upi-verif-actions">
                              {canOverride && !["SUCCEEDED", "FAILED", "REVERSED"].includes(p.status) && (
                                <button type="button" className="btn btn-secondary btn-sm upi-btn-sm"
                                  onClick={() => openManual(p.id, "mark_paid", undefined, undefined, p.status)}>
                                  Mark paid
                                </button>
                              )}
                              <Link className="upi-inline-link" to={`/payments/${encodeURIComponent(p.id)}`}>Open payment</Link>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="upi-verif-group">
              <div className="upi-subhead-row">
                <div>
                  <h3 className="upi-subhead">UTR claims</h3>
                  <p className="upi-subtext">Customer-submitted UTR references. Approve or reject each claim only after checking the bank statement.</p>
                </div>
              </div>
              {verificationClaims.length === 0 ? (
                <div className="upi-empty-inline">
                  <span className="upi-status-dot" aria-hidden="true" />
                  No UTR claims yet. A customer can submit a UTR on the signed payment page; it is a claim, not confirmation.
                </div>
              ) : (
                <div className="table-wrap upi-table-wrap upi-responsive-table">
                  <table className="ref upi-data-table upi-claims-table">
                    <thead><tr><th>UTR</th><th>Payment</th><th>Source</th><th>Submitted</th><th>Decision / verdict</th><th>Actions</th></tr></thead>
                    <tbody>
                      {verificationClaims.map((c) => {
                        const res = (verification.data?.resolutions ?? []).find((r) => (r.claimId ?? r.claim_id) === c.id);
                        const source = c.submitted_by === "customer_page" ? "Customer payment page" : c.submitted_by === "merchant" ? "Merchant" : c.submitted_by;
                        const decided = res?.outcome === "paid" || res?.outcome === "rejected";
                        return (
                          <tr key={c.id}>
                            <td data-label="UTR"><span className="mono upi-utr">{c.utr}</span></td>
                            <td data-label="Payment"><Link className="mono upi-payment-link" to={`/payments/${encodeURIComponent(c.payment_id)}`}>{c.payment_id}</Link></td>
                            <td data-label="Source" className="upi-source-cell">{source}</td>
                            <td data-label="Submitted" className="muted upi-time-cell"
                              title={timestamp(c.submitted_at)}>{relative(c.submitted_at)}</td>
                            <td data-label="Decision" className="upi-decision-cell">
                              <div className="upi-cell-stack">
                                {res ? (
                                  <span className="upi-decision">
                                    <span className={`tag ${res.outcome === "paid" ? "ok" : "quiet"}`}>
                                      {res.outcome === "paid" ? "Manually approved" : "Rejected"}
                                    </span>
                                    <span className="upi-decision-meta">
                                      {res.actor ?? "owner"}{(res.reason) ? ` — ${res.reason}` : ""}
                                      {(res.evidenceRef ?? res.evidence_ref) ? ` · ${res.evidenceRef ?? res.evidence_ref}` : ""}
                                    </span>
                                  </span>
                                ) : c.review
                                  ? <span className={`tag ${c.review.verdict === "verified" ? "ok" : c.review.verdict === "not_found" ? "warn" : "quiet"}`} title={c.review.detail}>{VERDICT_LABEL[c.review.verdict] ?? c.review.verdict}</span>
                                  : <span className="upi-pending-verdict"><span className="upi-status-dot" aria-hidden="true" /> awaiting verification</span>}
                                {c.payment_status && (
                                  <span className="upi-payment-state">Payment: {stateLabel(c.payment_status)}</span>
                                )}
                              </div>
                            </td>
                            <td data-label="Actions" className="upi-actions-cell">
                              <span className="upi-verif-actions">
                                {automatedReady && !decided && (
                                  <button type="button" className="upi-inline-link upi-inline-button" disabled={checking === c.id}
                                    onClick={() => void askVerifier(c.id, automatedReady)}>
                                    {checking === c.id ? "Checking…" : "Verify now"}
                                  </button>
                                )}
                                {canOverride && !decided && (
                                  <>
                                    <button type="button" className="btn btn-secondary btn-sm upi-btn-sm"
                                      onClick={() => openManual(c.payment_id, "approve_utr", c.id, c.utr, c.payment_status ?? undefined)}>
                                      Approve UTR
                                    </button>
                                    <button type="button" className="upi-danger-link upi-inline-button"
                                      onClick={() => openManual(c.payment_id, "reject_utr", c.id, c.utr, c.payment_status ?? undefined)}>
                                      Reject UTR
                                    </button>
                                  </>
                                )}
                                <Link className="upi-inline-link" to={`/payments/${encodeURIComponent(c.payment_id)}`}>Open payment</Link>
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
        <BankStatementEvidencePanel
          payments={verification.data?.payments ?? []}
          onChanged={() => verification.reload()}
        />
      </section>

      {manual && (
        <div className="upi-modal-backdrop" role="dialog" aria-modal="true" aria-label={MANUAL_TITLE[manual.action]}>
          <form className="upi-modal" onSubmit={submitManual}>
            <div className="upi-modal-head">
              <div>
                <span className="upi-modal-eyebrow">Manual resolution</span>
                <h2>{MANUAL_TITLE[manual.action]}</h2>
              </div>
              <span className="upi-modal-badge">Owner override</span>
            </div>
            <p className="upi-modal-desc">
              Payment <span className="mono">{manual.paymentId}</span>
              {manual.status ? ` · current status ${manual.status}` : ""}
              {manual.utr ? ` · UTR ${manual.utr}` : ""}.{" "}
              {manual.action === "mark_paid"
                ? "This records a manual assertion and moves the payment to SUCCEEDED through the state machine. It is labelled Manually marked paid, not bank verified. Payments of ₹10,000 or more need owner confirmation (this owner-only control), reason and evidence."
                : manual.action === "approve_utr"
                  ? "This approves the UTR claim and moves the payment to SUCCEEDED through the state machine. It is labelled Manually marked paid, not bank verified. Payments of ₹10,000 or more need owner confirmation (this owner-only control), reason and evidence."
                  : "This rejects the UTR claim; the payment status is not changed."}
            </p>
            <div className="upi-modal-fields">
              <label className="field upi-field-full" htmlFor="upi-manual-reason"><span className="upi-field-label">Reason (required)</span>
                <textarea id="upi-manual-reason" className="input" rows={3} maxLength={500} value={manualReason}
                  onChange={(e) => setManualReason(e.target.value)} required placeholder="Checked bank statement credit on 17 Dec…" />
              </label>
              <label className="field" htmlFor="upi-manual-evidence-kind"><span className="upi-field-label">Evidence kind</span>
                <select id="upi-manual-evidence-kind" className="select" value={manualEvidenceKind}
                  onChange={(e) => setManualEvidenceKind(e.target.value)} aria-label="Evidence kind">
                  <option value="bank_statement">Bank statement</option>
                  <option value="provider_confirmation">Provider confirmation</option>
                  <option value="utr_claim">Customer UTR claim</option>
                  <option value="manual_review">Manual review</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <label className="field" htmlFor="upi-manual-evidence-ref"><span className="upi-field-label">Evidence reference (required)</span>
                <input id="upi-manual-evidence-ref" className="input" value={manualEvidenceRef}
                  onChange={(e) => setManualEvidenceRef(e.target.value)} required maxLength={200}
                  placeholder="Statement row / credit reference" />
              </label>
              <label className="field upi-field-full" htmlFor="upi-manual-confirm"><span className="upi-field-label">Type {MANUAL_WORDING[manual.action]} to confirm</span>
                <input id="upi-manual-confirm" className="input" value={manualConfirm}
                  onChange={(e) => setManualConfirm(e.target.value)} required autoComplete="off"
                  placeholder={MANUAL_WORDING[manual.action]} aria-label="Confirmation phrase" />
              </label>
            </div>
            {manualError && <p className="upi-inline-error" role="alert">{manualError}</p>}
            <div className="upi-modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setManual(null)} disabled={manualBusy}>Cancel</button>
              <button type="submit" className="btn btn-primary upi-modal-submit" disabled={manualBusy || manualConfirm.trim() !== MANUAL_WORDING[manual.action]}>
                {manualBusy ? "Saving…" : `Confirm ${MANUAL_WORDING[manual.action]}`}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
