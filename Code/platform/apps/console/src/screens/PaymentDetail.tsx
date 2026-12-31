import { useState } from "react";
import { useCan } from "../auth.js";
import { Link, useLocation, useParams } from "react-router-dom";
import { useApi, getJson, type Meta, type PaymentDetail as DetailData, type PaymentHistory } from "../api.js";
import {
  StatusPill, LoadingState, ErrorState, EmptyState, PartialBanner,
  money, timestamp, relative, countOf, methodLabel, PageHead } from "../components.js";

/** A recorded event, in words: the note if there is one, otherwise the outcome. */
function describeEvent(after: unknown): string {
  if (!after || typeof after !== "object") return "";
  const a = after as { outcome?: unknown; note?: unknown };
  const bits = [typeof a.outcome === "string" ? a.outcome : "", typeof a.note === "string" && a.note ? `“${a.note}”` : ""]
    .filter(Boolean);
  return bits.length ? ` · ${bits.join(" · ")}` : "";
}

/** Statuses in the words a merchant uses, for the activity table. */
function plainStatus(s: string): string {
  const map: Record<string, string> = {
    CREATED: "Created", PROCESSING: "Processing", REQUIRES_ACTION: "Needs the payer",
    PENDING_VERIFICATION: "Checking with the provider", SUCCEEDED: "Paid", FAILED: "Failed", REVERSED: "Reversed",
  };
  return map[s] ?? s;
}

export function PaymentDetail({ meta }: { meta: Meta | null }) {
  const canVerify = useCan("payment:verify");
  const canRefund = useCan("refund:create");
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const stateFrom = (location.state as { from?: unknown } | null)?.from;
  // Return to the exact filtered list the merchant opened this payment from; direct URLs and
  // out-of-app referrers fall back to the plain list.
  const backTo = typeof stateFrom === "string" && /^\/payments(\?|$)/.test(stateFrom) ? stateFrom : "/payments";
  const res = useApi<DetailData>(`/api/payments/${encodeURIComponent(id ?? "")}`);
  const history = useApi<PaymentHistory>(`/api/payments/${encodeURIComponent(id ?? "")}/verification-history`);
  const exchange = useApi<{
    exchanges: Array<{ at: string; kind: string; from: string | null; to: string; state_version: number }>;
    engine_events: Array<{ event_type: string; outcome: string; received_at: string }>;
    verifications: Array<{ at: string; claim_id: string; verifier: string; verdict: string; detail: string }>;
    raw_payloads: boolean; note: string;
  }>(`/api/payments/${encodeURIComponent(id ?? "")}/exchange`);
  const [sim, setSim] = useState<{ kind: "idle" | "busy" | "done" | "error"; message?: string }>({ kind: "idle" });
  const [ownRefundAmount, setOwnRefundAmount] = useState("");
  const [ownRefundRef, setOwnRefundRef] = useState("");
  const [ownRefundKind, setOwnRefundKind] = useState("bank_statement");
  const [ownRefundNote, setOwnRefundNote] = useState("");
  const [ownRefundConfirm, setOwnRefundConfirm] = useState("");
  const [ownRefundState, setOwnRefundState] = useState<{ kind: "idle" | "busy" | "done" | "error"; message?: string }>({ kind: "idle" });

  async function submitOwnRefundEvidence(e: React.FormEvent) {
    e.preventDefault();
    const amount = Math.round(Number(ownRefundAmount) * 100);
    if (!Number.isFinite(amount) || amount <= 0) {
      setOwnRefundState({ kind: "error", message: "Enter the externally refunded amount in rupees, for example 250.00." });
      return;
    }
    setOwnRefundState({ kind: "busy" });
    try {
      const body = await getJson<{ evidence?: { id: string; status: string }; note?: string }>(
        `/api/payments/${encodeURIComponent(id ?? "")}/refund-evidence`,
        { method: "POST", body: JSON.stringify({ amount, refund_ref: ownRefundRef, evidence_kind: ownRefundKind, note: ownRefundNote,
          ...(amount >= 1_000_000 ? { owner_confirmation: ownRefundConfirm } : {}) }) },
      );
      setOwnRefundState({
        kind: "done",
        message: `${body.note ?? "Refund recorded as external evidence only."} Evidence ${body.evidence?.id ?? ""}.`,
      });
      setOwnRefundAmount(""); setOwnRefundRef(""); setOwnRefundNote(""); setOwnRefundConfirm("");
      res.reload();
    } catch (err) {
      setOwnRefundState({ kind: "error", message: (err as Error).message });
    }
  }

  async function simulate() {
    setSim({ kind: "busy" });
    try {
      const out = await getJson<{ note?: string }>(`/api/payments/${encodeURIComponent(id ?? "")}/simulate`,
        { method: "POST", body: JSON.stringify({ outcome: "SUCCEEDED" }) });
      setSim({ kind: "done", message: out.note ?? "simulated" });
      res.reload(); exchange.reload(); history.reload();
    } catch (e) {
      setSim({ kind: "error", message: (e as Error).message });
    }
  }
  const [reviewOutcome, setReviewOutcome] = useState("confirmed");
  const [reviewNote, setReviewNote] = useState("");
  const [reviewState, setReviewState] = useState<{ kind: "idle" | "busy" | "done" | "error"; message?: string }>({ kind: "idle" });
  const [upiCopied, setUpiCopied] = useState<"idle" | "copied" | "failed">("idle");

  async function submitReview(e: React.FormEvent) {
    e.preventDefault();
    setReviewState({ kind: "busy" });
    try {
      const body = await getJson<{ outcome: string; status: string; status_unchanged?: boolean }>(
        `/api/payments/${encodeURIComponent(id ?? "")}/review`,
        { method: "POST", body: JSON.stringify({ outcome: reviewOutcome, note: reviewNote }) },
      );
      const ownVpa = res.data?.payment.provider === "upi_vpa";
      // A review is evidence with a name on it; the payment does not move.
      setReviewState({ kind: "done",
        message: body.status_unchanged
          ? (ownVpa
            ? `Recorded as ${body.outcome} against your bank statement. Nelabs does not hold or settle the money, so the payment status stays ${body.status}.`
            : `Recorded as ${body.outcome}. The payment is still ${body.status} — only a provider read settles it.`)
          : `Recorded as ${body.outcome}.` });
      setReviewNote("");
      history.reload();
    } catch (err) {
      setReviewState({ kind: "error", message: (err as Error).message });
    }
  }
  const [action, setAction] = useState<{ kind: "idle" | "busy" | "note"; message?: string }>({ kind: "idle" });
  const [utr, setUtr] = useState("");
  const [utrState, setUtrState] = useState<{ kind: "idle" | "busy" | "done" | "error"; message?: string; outcome?: string; count?: string }>({ kind: "idle" });

  async function submitUtr() {
    setUtrState({ kind: "busy" });
    try {
      const out = await getJson<{ outcome: string; note?: string; status_unchanged?: boolean; status: string;
        attempts?: number; remaining?: number; reused_on?: string[] }>(
        `/api/payments/${encodeURIComponent(id ?? "")}/utr`,
        { method: "POST", body: JSON.stringify({ utr }) },
      );
      // The platform records the UTR; it does not move the payment. Say so, plainly.
      setUtrState({
        kind: "done",
        outcome: out.outcome,
        // The count is the point of keeping a log: how often has this payment been claimed paid?
        count: typeof out.attempts === "number"
          ? ` ${out.attempts} of 5 UTR submissions used${out.remaining === 0 ? " — further claims need a human review" : ""}.`
          : "",
        message: `${out.note ?? "recorded"}${out.status_unchanged ? ` Status is still ${out.status} — a UTR alone does not settle a payment.` : ""}`,
      });
      history.reload();
    } catch (e) {
      setUtrState({ kind: "error", message: (e as Error).message });
    }
  }

  async function verify() {
    setAction({ kind: "busy" });
    try {
      const body = await getJson<{
        payment: { status: string };
        verification?: { provider_read?: boolean; result?: string };
      }>(`/api/payments/${encodeURIComponent(id ?? "")}/verify`, { method: "POST" });
      // provider_read is false when the payment was already final: nobody was asked, so
      // saying "the provider answered" would invent a response.
      if (body.verification && body.verification.provider_read === false) {
        // Two honest cases with the same flag: nothing was asked (already final), or we
        // asked and got nothing back. They are not the same sentence.
        setAction({ kind: "note", message: body.verification.result === "unknown"
          ? `The provider did not answer. The payment is now ${body.payment.status} and needs a person to confirm it.`
          : `This payment is already ${body.payment.status}. No provider check was made, and nothing changed.` });
      } else {
        setAction({ kind: "note", message: `Provider answered: ${body.payment.status}. Reload to see the new state.` });
      }
    } catch (e) {
      // A refusal is information, not a crash: say what the platform said.
      setAction({ kind: "note", message: (e as Error).message });
    }
  }

  if (res.state === "loading") {
    return <div className="card"><LoadingState rows={8} label="Loading payment…" /></div>;
  }

  if (res.state === "error") {
    return (
      <div>
        <ErrorState
          title={(res.error ?? "").toLowerCase().includes("no such payment") ? "We could not find that payment" : "We could not load this payment"}
          message={res.error ?? "unknown error"}
          onRetry={res.reload}
        />
        <p style={{ marginTop: "var(--space-4)" }}><Link to={backTo}>Back to payments</Link></p>
      </div>
    );
  }

  if (!res.data) return null;
  const d = res.data;
  const p = d.payment;
  const partial = d.decision === null || d.decisionUnavailable === true;
  const isOwnVpa = p.provider === "upi_vpa";
  const upiCollection = d.upiCollection ?? null;
  const upiParams = isOwnVpa && upiCollection
    ? (() => {
        const params = new URLSearchParams({
          pa: upiCollection.vpa,
          pn: upiCollection.holderName || upiCollection.label || upiCollection.vpa,
          am: (p.amount / 100).toFixed(2),
          cu: "INR",
        });
        if (p.reference) params.set("tn", p.reference.slice(0, 50));
        return params;
      })()
    : null;
  const upiUri = upiParams ? `upi://pay?${upiParams.toString()}` : null;
  const claimsForStage = history.data?.claims ?? [];
  const reviewsForStage = (history.data?.events ?? []).filter((e) => e.action === "payment.manual_review");
  const lastReview = reviewsForStage[reviewsForStage.length - 1];
  const reviewOutcomeRecorded = (lastReview?.after as { outcome?: string } | undefined)?.outcome;
  const lastClaimAt = claimsForStage.reduce((max, c) => Math.max(max, Date.parse(c.submittedAt)), 0);
  const lastReviewAt = lastReview ? Date.parse(lastReview.at) : 0;
  const collectionStage = claimsForStage.length === 0
    ? "Awaiting payment"
    : (lastReview && lastReviewAt >= lastClaimAt && reviewOutcomeRecorded === "confirmed")
      ? "Confirmed against statement"
      : "UTR recorded";

  async function copyUpiLink() {
    try {
      if (!upiUri || !navigator.clipboard) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(upiUri);
      setUpiCopied("copied");
    } catch {
      setUpiCopied("failed");
    }
  }

  return (
    <div className="stack payment-detail-page" style={{ marginTop: 0 }}>
      <PageHead />
      {partial && <PartialBanner what="The routing decision for this payment was not recorded, so which providers were considered is unknown. The payment itself loaded." />}

      <div className="row">
        <Link to={backTo} className="hint">← Payments</Link>
      </div>

      <div className="card">
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div>
            <div className="hint">Payment</div>
            <div style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: "var(--type-size-lg)", fontWeight: 600 }}>{p.id}</div>
            <div className="row" style={{ marginTop: "var(--space-2)" }}>
              <StatusPill status={p.status} />
              <span className="hint">{p.method.replace("upi_", "UPI ")} · {p.provider}</span>
            </div>
          </div>
          <span className="spacer" />
          <div style={{ textAlign: "right" }}>
            <div className="hint">Amount</div>
            <div style={{ fontSize: "var(--type-size-xl)", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{money(p.amount)}</div>
            {p.refunded > 0 && <div className="hint">Refunded {money(p.refunded)}</div>}
          </div>
        </div>

        <div className="row" style={{ marginTop: "var(--space-4)" }}>
          {!isOwnVpa && (
            <button className="btn btn-secondary" onClick={verify} disabled={action.kind === "busy" || !canVerify}
              title={!canVerify ? "Your role cannot verify payments (needs payment:verify)." : undefined}>
              {action.kind === "busy" ? "Asking the provider…" : "Verify with provider"}
            </button>
          )}
          {p.status === "SUCCEEDED"
            ? (canRefund
              ? <Link className="btn btn-secondary" to="/refunds">Refund</Link>
              : <span className="hint" title="Your role cannot create refunds (needs refund:create).">Refund — your role is read-only for money</span>)
            : <span className="hint" title="Only a succeeded payment can be refunded.">Refund needs a succeeded payment</span>}
        </div>
        <p className="hint" style={{ margin: "var(--space-2) 0 0" }}>
          {isOwnVpa
            ? "This payment went directly to your UPI ID — there is no provider to ask. Record the UTR and confirm it against your bank statement below."
            : "Verification reads the provider and applies what it says. It never re-attempts the payment."}
        </p>

        {action.kind === "note" && action.message && (
          <div className="banner banner-info" role="status" style={{ marginTop: "var(--space-3)" }}>
            <div>{action.message}</div>
          </div>
        )}
      </div>

      {isOwnVpa && (
        <div className="card">
          <h2>UPI collection</h2>
          <p className="hint" style={{ marginTop: 0 }}>
            Money for this payment goes straight to your UPI account. Nelabs never holds or settles it.
          </p>
          {upiCollection ? (
            <>
              <dl className="defs">
                <div><dt>UPI ID</dt><dd className="mono">{upiCollection.vpa}</dd></div>
                <div><dt>Payee name</dt><dd>{upiCollection.holderName || upiCollection.label || upiCollection.vpa}</dd></div>
                <div>
                  <dt>Collection status</dt>
                  <dd>
                    <span className={`tag ${collectionStage === "Confirmed against statement" ? "ok" : collectionStage === "UTR recorded" ? "warn" : "quiet"}`}>
                      {collectionStage}
                    </span>
                  </dd>
                </div>
                {lastReview && (
                  <div>
                    <dt>Bank statement check</dt>
                    <dd>
                      {reviewOutcomeRecorded ?? "recorded"} · {lastReview.actor} · {timestamp(lastReview.at)}
                      {typeof (lastReview.after as { note?: unknown } | undefined)?.note === "string"
                        && (lastReview.after as { note: string }).note
                        ? ` · ${(lastReview.after as { note: string }).note}` : ""}
                    </dd>
                  </div>
                )}
              </dl>
              {upiUri && (
                <div style={{ marginTop: "var(--space-3)" }}>
                  <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                    <a className="btn btn-secondary btn-sm" href={upiUri}>Open in UPI app</a>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyUpiLink()}>
                      Copy payment link
                    </button>
                  </div>
                  {upiCopied === "copied" && <p className="hint" role="status">Payment link copied.</p>}
                  {upiCopied === "failed" && (
                    <p className="hint" role="alert">Copy failed. Use the UPI ID and amount in a UPI app instead.</p>
                  )}
                  <p className="hint">
                    Ask the customer to pay <strong>{money(p.amount)}</strong> to this UPI ID from a different UPI
                    app or account — not the one collecting.
                  </p>
                </div>
              )}
              <p className="hint" style={{ marginBottom: 0 }}>
                Awaiting payment → UTR recorded → Confirmed against statement. The payment status is not set by
                a human review; this stage records the evidence you have.
              </p>
            </>
          ) : (
            <p className="hint">No UPI ID is attached to this payment.</p>
          )}
        </div>
      )}

      <div className="grid-1-1">
        <div className="card">
          <h2>Payment information</h2>
          <dl className="defs">
            <div><dt>Status</dt><dd><StatusPill status={p.status} /></dd></div>
            <div><dt>Method</dt><dd>{methodLabel(p.method)}</dd></div>
            <div><dt>Provider</dt><dd>{p.provider}</dd></div>
            <div><dt>Currency</dt><dd>{p.currency}</dd></div>
            <div><dt>Reference</dt><dd className="mono">{p.reference || "—"}</dd></div>
            <div><dt>Refunded</dt><dd>{p.refunded > 0 ? money(p.refunded) : "—"}</dd></div>
            <div><dt>Created</dt><dd>{timestamp(p.createdAt)}</dd></div>
            <div><dt>Age</dt><dd>{relative(p.createdAt)}</dd></div>
            {p.expiresAt && (
              <div>
                <dt>{p.expired ? "Expired" : "Payable until"}</dt>
                <dd>
                  {p.expired
                    ? <><span className="tag warn">expired</span> {timestamp(p.expiresAt)} · {relative(p.expiresAt)}</>
                    : timestamp(p.expiresAt)}
                  {p.expired && <span className="hint" style={{ display: "block", marginTop: 4 }}>
                    The link lapsed. A payment the provider confirms after this still settles — it is recorded
                    as a late recovery, never as a failure.
                  </span>}
                </dd>
              </div>
            )}
          </dl>
        </div>

        {(p.status === "PENDING_VERIFICATION" || p.status === "PROCESSING"
          || (isOwnVpa && p.status !== "FAILED" && p.status !== "REVERSED")) && (
          <div className="card">
            <h2>Bank reference (UTR)</h2>
            <p className="hint" style={{ marginTop: 0 }}>
              If the customer has the twelve-digit reference from their bank, record it here.
              It goes into the verification queue — it does not mark the payment paid.
              {isOwnVpa ? " After checking your bank statement, record a review below." : ""}
            </p>
            <div className="row" style={{ gap: "var(--space-2)", alignItems: "flex-end" }}>
              <label className="field" style={{ flex: 1 }}>
                <span className="hint">UTR</span>
                <input
                  className="input"
                  inputMode="numeric"
                  maxLength={12}
                  value={utr}
                  onChange={(e) => setUtr(e.target.value)}
                  aria-label="UTR"
                  placeholder="123456789012"
                />
              </label>
              <button className="btn btn-primary" onClick={submitUtr} disabled={utrState.kind === "busy" || utr.length !== 12}>
                {utrState.kind === "busy" ? "Recording…" : "Record UTR"}
              </button>
            </div>
            {utrState.kind === "done" && (
              <p className="hint" role="status" style={{ marginTop: "var(--space-2)" }}>
                <strong>{utrState.outcome}</strong> — {utrState.message}{utrState.count ?? ""}
              </p>
            )}
            {utrState.kind === "error" && (
              <p className="hint" role="alert" style={{ marginTop: "var(--space-2)", color: "var(--colour-danger)" }}>
                {utrState.message}
              </p>
            )}
          </div>
        )}

        <div className="card">
          <h2>Routing</h2>
          {d.decision === null ? (
            <p className="hint">No routing decision recorded for this payment.</p>
          ) : (
            <dl className="defs defs-stack">
              <div><dt>Chosen at the time</dt><dd>{d.decision.then ?? "no provider"}</dd></div>
              <div><dt>Would route to</dt><dd>{d.decision.now ?? "no provider is permitted now"}</dd></div>
              <div><dt>Eligible now</dt><dd>{(d.decision.eligibleNow ?? []).length > 0 ? (d.decision.eligibleNow ?? []).join(", ") : "—"}</dd></div>
              <div><dt>Excluded now</dt><dd>{countOf((d.decision.excludedNow ?? []).length)}</dd></div>
              <div><dt>Would route differently now</dt><dd>{d.decision.drift ? "yes" : "no"}</dd></div>
            </dl>
          )}
          {d.decision?.drift && d.decision.because && (
            <p className="hint" style={{ marginTop: "var(--space-2)" }}>{d.decision.because}</p>
          )}
        </div>
      </div>

      <div className="grid-1-1">
        <div className="card">
          <h2>Lifecycle</h2>
          {(d.timeline ?? []).length === 0 ? (
            <p className="hint">Nothing recorded yet.</p>
          ) : (
            <ul className="timeline">
              {d.timeline.map((t, i) => (
                <li key={i}>
                  <div className="t">{timestamp(t.at)}</div>
                  <div className="l">{t.label}</div>
                  <div className="d">{t.detail}</div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <h2>Verification history</h2>
          {history.data && (
            <>
              <p className="hint" style={{ marginTop: 0 }}>
                {history.data.attempts
                  ? `${history.data.attempts.attempts} automatic attempt${history.data.attempts.attempts === 1 ? "" : "s"}`
                    + (history.data.attempts.escalated ? " · escalated to a person" : " · still automatic")
                  : "No automatic verification is scheduled for this payment."}
              </p>
              <div className="table-wrap" style={{ marginBottom: 12 }}>
                <table>
                  <thead><tr><th>UTR claim</th><th>Submitted</th><th>Automatic verdict</th></tr></thead>
                  <tbody>
                    {(history.data.claims ?? []).length === 0 ? (
                      <tr><td colSpan={3} className="muted">No claim has been recorded against this payment.</td></tr>
                    ) : (history.data.claims ?? []).map((c) => (
                      <tr key={c.id}>
                        <td className="mono">{c.utr}</td>
                        <td className="muted">{timestamp(c.submittedAt)} · {c.submittedBy}</td>
                        <td>
                          {c.review
                            ? <span className="tag quiet" title={`${c.review.verifier} · ${c.review.detail}`}>
                                {c.review.verdict}
                              </span>
                            : <span className="muted" title="No verifier has been asked about this claim.">none asked</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <form onSubmit={submitReview} className="row" style={{ alignItems: "flex-end", gap: 10, flexWrap: "wrap" }}>
                <label className="field" style={{ flex: "1 1 220px", minWidth: 200 }}>
                  <span className="hint">What did you find?</span>
                  <select className="select" value={reviewOutcome} aria-label="Review outcome"
                    onChange={(e) => setReviewOutcome(e.target.value)}>
                    <option value="confirmed">Confirmed in the statement</option>
                    <option value="not_found">Not in the statement</option>
                    <option value="inconclusive">Cannot tell yet</option>
                  </select>
                </label>
                <label className="field" style={{ flex: "1 1 260px" }}>
                  <span className="hint">Note (who checked what)</span>
                  <input className="input" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)}
                    placeholder="credit visible in HDFC statement, 14 Dec" aria-label="Review note" />
                </label>
                <button className="btn btn-secondary" type="submit" disabled={reviewState.kind === "busy" || !canVerify}
                  title={!canVerify ? "Your role cannot record verification reviews (needs payment:verify)." : undefined}>
                  {reviewState.kind === "busy" ? "Recording…" : "Record review"}
                </button>
              </form>
              {reviewState.message && (
                <p className={reviewState.kind === "error" ? "hint" : "hint"} role={reviewState.kind === "error" ? "alert" : "status"}
                  style={{ marginBottom: 0, color: reviewState.kind === "error" ? "var(--colour-danger)" : undefined }}>
                  {reviewState.message}
                </p>
              )}
              <p className="hint" style={{ marginBottom: 0 }}>
                {isOwnVpa
                  ? "For a payment to your own UPI ID, confirming this in your bank statement records the evidence above. Nelabs does not hold or settle the money, so the payment status does not change."
                  : "A review is evidence with a name on it. It never moves the payment: settling is a provider read."}
              </p>
              {(history.data.events ?? []).length > 0 && (
                <ul className="timeline" style={{ marginTop: "var(--space-3)" }}>
                  {(history.data.events ?? []).map((e, i) => (
                    <li key={i}>
                      <div className="t">{timestamp(e.at)}</div>
                      <div className="l">{e.action}</div>
                      <div className="d">{e.actor}{describeEvent(e.after)}</div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {(d.verification ?? []).length === 0 ? (
            <p className="hint" style={{ marginBottom: 0 }}>
              {isOwnVpa
                ? "No automatic provider verification applies to a payment collected to your own UPI ID. Record the UTR and confirm it against your bank statement."
                : "No automatic provider verification has run against this payment yet. Verify with the provider if it has gone quiet and the status has not moved."}
            </p>
          ) : (
            <ul className="timeline">
              {(d.verification ?? []).map((v, i) => (
                <li key={i}>
                  <div className="t">{timestamp(v.at)}</div>
                  <div className="l">{v.result}</div>
                  <div className="d">{v.note}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="card">
        <h2>Payment activity</h2>
        <p className="hint" style={{ marginTop: 0 }}>
          What happened with your provider on this payment, in order.
        </p>
        {exchange.data && (
          <>
            <div className="table-wrap" style={{ marginBottom: 10 }}>
              <table>
                <thead><tr><th>When</th><th>Source</th><th>Status change</th></tr></thead>
                <tbody>
                  {(exchange.data.exchanges ?? []).length === 0 ? (
                    <tr><td colSpan={3} className="muted">Nothing has been recorded for this payment yet.</td></tr>
                  ) : (exchange.data.exchanges ?? []).map((x, i) => (
                    <tr key={i}>
                      <td className="muted">{timestamp(x.at)}</td>
                      <td><span className="tag quiet">{x.kind === "api" ? "your request" : x.kind === "engine" ? "provider" : x.kind}</span></td>
                      <td>{x.from ? `${plainStatus(x.from)} → ${plainStatus(x.to)}` : plainStatus(x.to)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {(exchange.data.verifications ?? []).length > 0 && (
              <div className="table-wrap" style={{ marginBottom: 10 }}>
                <table>
                  <thead><tr><th>When</th><th>Asked</th><th>Answer</th><th>Detail</th></tr></thead>
                  <tbody>
                    {(exchange.data.verifications ?? []).map((v, i) => (
                      <tr key={i}>
                        <td className="muted">{timestamp(v.at)}</td>
                        <td>{v.verifier}</td>
                        <td><span className="tag quiet">{v.verdict}</span></td>
                        <td className="muted">{v.detail || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="hint" style={{ marginBottom: 0 }}>{exchange.data.note}</p>
          </>
        )}
        {meta?.source === "demo" && (
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn btn-secondary" type="button" disabled={sim.kind === "busy" || !canVerify}
              title={!canVerify ? "Your role cannot simulate provider answers (needs payment:verify)." : undefined}
              onClick={() => void simulate()}>
              {sim.kind === "busy" ? "Simulating…" : "Simulate provider confirmation"}
            </button>
            <span className="hint">Sandbox only — the live route refuses this with 409.</span>
          </div>
        )}
        {sim.message && (
          <p className="hint" role={sim.kind === "error" ? "alert" : "status"}
            style={{ marginBottom: 0, color: sim.kind === "error" ? "var(--colour-danger)" : undefined }}>
            {sim.message}
          </p>
        )}
      </div>

      <div className="card">
        <div className="row" style={{ marginBottom: "var(--space-3)" }}>
          <h2 style={{ margin: 0 }}>Refunds</h2>
          <span className="spacer" />
          {(d.refunds ?? []).length > 0 && <span className="hint">{countOf((d.refunds ?? []).length)}</span>}
        </div>
        {p.status === "SUCCEEDED" && (
          <div className="row" style={{ marginBottom: "var(--space-3)" }}>
            {meta?.source === "live"
              ? <Link className="btn btn-secondary btn-sm" to="/refunds">Create refund</Link>
              : <button className="btn btn-secondary btn-sm" type="button" disabled
                  title="No provider is attached in the sandbox, so a refund could not be sent anywhere.">
                  Create refund
                </button>}
            <span className="hint">Refunds need a provider; in demo mode there is none to refund against.</span>
          </div>
        )}
        {d.refundsUnavailable ? (
          <PartialBanner what="Refunds for this payment could not be read just now. This is not a statement that there are none - retry before assuming that." />
        ) : (d.refunds ?? []).length === 0 ? (
          <EmptyState title="No refunds on this payment" body="A refund can be created for a succeeded payment." />
        ) : (
          <div className="table-wrap" style={{ border: "none" }}>
            <table>
              <thead><tr><th>Refund</th><th>Status</th><th className="num">Amount</th><th>Created</th></tr></thead>
              <tbody>
                {d.refunds.map((r) => (
                  <tr key={r.id}>
                    <td className="mono">{r.id}</td>
                    <td><StatusPill status={r.status} /></td>
                    <td className="num">{money(r.amount)}</td>
                    <td>{timestamp(r.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isOwnVpa && meta?.source === "live" && (
        <div className="card">
          <h2>Own-UPI refund evidence</h2>
          <p className="hint" style={{ marginTop: 0 }}>
            Record a refund you sent from your own UPI app or bank account. Nelabs never moves these
            funds; this is an evidence trail only and the payment status stays {p.status}.
          </p>
          {d.refundEvidenceUnavailable ? (
            <PartialBanner what="Own-UPI refund evidence could not be read just now. This is not a statement that no refunds were recorded — retry before assuming that." />
          ) : (d.refundEvidence ?? []).length === 0 ? (
            <EmptyState title="No external refund evidence recorded" body="Record one below with the UPI/bank refund reference." />
          ) : (
            <div className="table-wrap" style={{ border: "none" }}>
              <table>
                <thead><tr><th>Evidence</th><th>Refund reference</th><th>Kind</th><th className="num">Amount</th><th>Recorded</th></tr></thead>
                <tbody>
                  {(d.refundEvidence ?? []).map((e) => (
                    <tr key={e.id}>
                      <td><span className="tag quiet">Refunded externally — evidence recorded</span><span className="hint" style={{ display: "block" }}>{e.note}</span></td>
                      <td className="mono">{e.refundRef}</td>
                      <td>{e.evidenceKind.replace(/_/g, " ")}</td>
                      <td className="num">{money(e.amount)}</td>
                      <td>{timestamp(e.recordedAt)}<span className="hint" style={{ display: "block" }}>by {e.recordedBy}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="hint">
            Recorded external refunds: {money(d.refundEvidenceRecordedAmount ?? 0)} · remaining refundable evidence capacity: {money(d.refundEvidenceRefundableAmount ?? 0)}
          </p>
          {canRefund && p.status === "SUCCEEDED" && (d.refundEvidenceRefundableAmount ?? 0) > 0 ? (
            <form className="row" onSubmit={(e) => { void submitOwnRefundEvidence(e); }} style={{ alignItems: "flex-end", flexWrap: "wrap", gap: 10 }}>
              <label className="field" style={{ flex: "0 1 120px" }}>Amount (₹)
                <input className="input" value={ownRefundAmount} onChange={(e) => setOwnRefundAmount(e.target.value)}
                  inputMode="decimal" placeholder="250.00" required />
              </label>
              <label className="field" style={{ flex: "1 1 180px" }}>Refund UTR / reference
                <input className="input" value={ownRefundRef} onChange={(e) => setOwnRefundRef(e.target.value)} maxLength={64} required />
              </label>
              <label className="field" style={{ flex: "1 1 180px" }}>Evidence kind
                <select className="select" value={ownRefundKind} onChange={(e) => setOwnRefundKind(e.target.value)}>
                  <option value="bank_statement">Bank statement</option>
                  <option value="upi_app_reference">UPI app reference</option>
                  <option value="merchant_record">Merchant record</option>
                </select>
              </label>
              <label className="field" style={{ flex: "1 1 240px" }}>Evidence note
                <input className="input" value={ownRefundNote} onChange={(e) => setOwnRefundNote(e.target.value)} maxLength={240}
                  placeholder="Refunded ₹250 to customer UPI on 24 Dec; bank ref…" required />
              </label>
              {Math.round(Number(ownRefundAmount) * 100) >= 1_000_000 && (
                <label className="field" style={{ flex: "1 1 100%" }}>Owner confirmation (required for ₹10,000+)
                  <input className="input" value={ownRefundConfirm} onChange={(e) => setOwnRefundConfirm(e.target.value)}
                    placeholder='Type RECORD EXTERNAL REFUND' autoComplete="off" required />
                </label>
              )}
              <button className="btn btn-primary" type="submit" disabled={ownRefundState.kind === "busy" ||
                (Math.round(Number(ownRefundAmount) * 100) >= 1_000_000 && ownRefundConfirm.trim() !== "RECORD EXTERNAL REFUND")}>
                {ownRefundState.kind === "busy" ? "Recording…" : "Record external refund evidence"}
              </button>
            </form>
          ) : (
            <p className="hint">
              {!canRefund ? "Your role cannot record refunds (needs refund:create)."
                : p.status !== "SUCCEEDED" ? "External refund evidence can be recorded only after the own-UPI payment is verified as SUCCEEDED."
                  : "Full refund evidence is already recorded for this payment."}
            </p>
          )}
          {ownRefundState.message && (
            <p className="hint" aria-live="polite" style={{ color: ownRefundState.kind === "error" ? "var(--colour-danger)" : undefined }}>
              {ownRefundState.message}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
