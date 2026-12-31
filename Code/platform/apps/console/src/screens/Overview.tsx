import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useApi, type Meta, type Overview as OverviewData } from "../api.js";
import { LoadingState, ErrorState, EmptyState, money, moneyCompact, percent, countOf, timestamp, relative, methodLabel } from "../components.js";
import { KpiCard, VolumeArea, RateRing, PaymentBars, pctChange } from "./KpiCards.js";
import { HomeSpotlight, type SpotlightStatus } from "./HomeSpotlight.js";
import { useAuth } from "../auth.js";

/**
 * Home.
 *
 * Layout follows the approved reference: greeting + date filters in the main content area,
 * KPI cards, activity chart beside the attention list, then provider performance and recent
 * payments. The environment is labelled in the greeting and sidebar; the redundant sandbox
 * instruction banner is intentionally absent.
 *
 * Two rules survive the redesign because they are not cosmetic:
 *   - every figure is read from /api/overview, never invented;
 *   - a number and the list it opens describe the same set of payments.
 */

const RANGES = [7, 30, 90] as const;

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function Pill({ status, testMode }: { status: string; testMode?: boolean }) {
  const tone =
    status === "SUCCEEDED" ? "ok" : status === "FAILED" ? "bad" :
    status === "REVERSED" ? "muted" : status === "PENDING_VERIFICATION" ? "warn" : "info";
  const label =
    status === "SUCCEEDED" ? "Succeeded" : status === "FAILED" ? "Failed" :
    status === "REVERSED" ? "Reversed" : status === "PENDING_VERIFICATION" ? "Checking" :
    status === "CREATED" ? "Created" : status === "PROCESSING" ? "Processing" :
    status === "REQUIRES_ACTION" ? "Action needed" : status;
  return (
    <span className={`pill ${tone}`} title={testMode ? "Sandbox payment" : undefined}>
      <span className="pill-dot" aria-hidden="true" />{label}
      {testMode && <span className="pill-test">TEST</span>}
    </span>
  );
}

interface SetupStatus {
  merchantId?: string;
  businessProfileComplete?: boolean;
  teamMembers?: number;
  verifiedProviders?: number;
  activation?: { state?: string; requested_at?: string | null; decided_at?: string | null; reason?: string | null };
}

/** First-run guide: a fresh workspace leads with what is still to do, not with six zero figures. */
function FreshSetup({ status }: { status: { businessProfileComplete: boolean; teamMembers: number; verifiedProviders: number } }) {
  const providers = status.verifiedProviders;
  const requiredDone = (status.businessProfileComplete ? 1 : 0) + (providers > 0 ? 1 : 0);
  const allDone = requiredDone === 2;

  return (
    <section className="panel setup-guide" data-testid="setup-guide" style={{ marginBottom: 18 }}>
      <div className="panel-head" style={{ marginBottom: 10 }}>
        <div>
          <h2>{allDone ? "You’re ready to test payments" : "Finish setting up your workspace"}</h2>
          <p>
            {allDone
              ? "Your profile and provider are ready. Take a test payment or create an API key — go-live approval with Nelabs comes later."
              : `${requiredDone} of 2 required steps done · inviting your team is optional.`}
          </p>
        </div>
        <span className={`tag${allDone ? " ok" : ""}`} style={{ flex: "none" }}>{requiredDone}/2 required</span>
      </div>
      <div className="setup-progress" aria-hidden="true"><span style={{ width: `${(requiredDone / 2) * 100}%` }} /></div>
      <div className="check-grid">
        <article className={`check-card${status.businessProfileComplete ? " done" : ""}`}>
          <div className="panel-head"><h2>1 · Business profile</h2><span className="tag">{status.businessProfileComplete ? "Done" : "Pending"}</span></div>
          <div className="check-body">
            <p>{status.businessProfileComplete
              ? "Your legal name, address and contact details are saved."
              : "Add your legal business name, type and registered address."}</p>
            {!status.businessProfileComplete && <Link className="btn btn-secondary btn-sm" to="/get-started">Open the checklist</Link>}
          </div>
        </article>

        <article className={`check-card${providers > 0 ? " done" : ""}`}>
          <div className="panel-head"><h2>2 · Connect a provider</h2><span className="tag">{providers > 0 ? "Done" : "Next step"}</span></div>
          <div className="check-body">
            <p>{providers > 0
              ? `${providers} verified provider connection${providers === 1 ? "" : "s"}.`
              : "Add a payment provider and verify its keys. Test keys stay test-only."}</p>
            <Link className={`btn ${providers > 0 ? "btn-secondary" : "btn-primary"} btn-sm`} to="/connectors/payment-processors">
              {providers > 0 ? "Manage providers" : "Connect a provider"}
            </Link>
          </div>
        </article>

        <article className={`check-card${status.teamMembers > 1 ? " done" : ""}`}>
          <div className="panel-head"><h2>3 · Invite your team</h2><span className="tag">{status.teamMembers > 1 ? "Done" : "Optional"}</span></div>
          <div className="check-body">
            <p>{status.teamMembers > 1
              ? `${status.teamMembers} people have access to this workspace.`
              : "Nelabs works solo too. Add an Admin, Operator or Viewer when you are ready."}</p>
            <Link className="btn btn-secondary btn-sm" to="/team">{status.teamMembers > 1 ? "View team" : "Invite your team"}</Link>
          </div>
        </article>
      </div>
      <p className="hint" style={{ margin: "12px 0 0" }}>
        Payment activation / go-live approval is handled by Nelabs later. It is not needed to explore the console
        or test with a provider — nothing here moves real money without a verified provider and permission.
      </p>
      <div className="setup-guide-actions">
        {allDone && <Link className="btn btn-primary btn-sm" to="/checkout">Take a test payment</Link>}
        <Link className="btn btn-secondary btn-sm" to="/get-started?welcome=1">Take the quick tour</Link>
        <Link className="btn btn-secondary btn-sm" to="/get-started">Go-live checklist</Link>
        <Link className="btn btn-secondary btn-sm" to="/keys">Create an API key</Link>
      </div>
    </section>
  );
}

export function Overview({ meta }: { meta: Meta | null }) {
  const [params, setParams] = useSearchParams();
  const requested = Number(params.get("days"));
  const days = (RANGES as readonly number[]).includes(requested) ? requested : 30;
  const metric = params.get("metric") === "count" ? "count" : "volume";

  const { me } = useAuth();
  const res = useApi<OverviewData>(`/api/overview?days=${days}`, { isEmpty: (d) => d.kpis.count === 0 });
  // Setup state is always read; the card only appears for a workspace with no payments yet.
  const setupQ = useApi<SetupStatus>("/api/onboarding/status");
  // Two queues that live on their own pages but decide "is anything wrong". Read here so
  // the merchant does not have to visit two screens to find out; a failure degrades to a
  // dash rather than a zero, because "0 waiting" would be a claim we cannot back.
  const verify = useApi<{ report: { total: number } }>("/api/verification");
  const refunds = useApi<{ total: number; summary: { count: number; amount: number; ambiguous: number } }>("/api/refunds?pageSize=1");
  // The card's number and the list it opens must be the same set, so the number is read from the
  // list endpoint with the same filter and window rather than recomputed from the totals here.
  const undecidedQueue = useApi<{ total: number }>(`/api/payments?status=UNDECIDED&days=${days}&pageSize=1`);
  // Checkout Studio status for the home spotlight card. The card never invents a count while loading
  // or after an error; it states the actual status or says the status is unavailable.
  const studioQ = useApi<{ source?: string; available?: boolean; configuration?: { version?: number; selectedOptionKeys?: unknown[]; selectedOptions?: unknown[]; optionCount?: number } | null }>("/api/configuration");

  // The period and the chart metric live in the URL, so refresh and back keep them.
  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v === null) next.delete(k); else next.set(k, v); }
    setParams(next, { replace: true });
  };

  // null until the environment is known: claiming "test mode" on first paint, before
  // the meta read returns, would be a guess presented as a status.
  const testMode = meta ? meta.acceptingPayments !== true : null;
  const st = setupQ.data;
  const setupReady = Boolean(st && typeof st.businessProfileComplete === "boolean"
    && typeof st.teamMembers === "number" && typeof st.verifiedProviders === "number");
  const showSetup = res.state === "empty" && setupReady;
  const firstName = (me?.name ?? "").trim().split(/\s+/)[0] ?? "";
  const studioStatus: SpotlightStatus = studioQ.state === "loading"
    ? { text: "Loading checkout setup…", tone: "loading" }
    : studioQ.state === "error"
      ? { text: "Checkout setup status unavailable", tone: "muted" }
      : studioQ.data?.available && studioQ.data.configuration
        ? (() => {
          const config = studioQ.data.configuration;
          const optionCount = config.optionCount ?? config.selectedOptions?.length ?? config.selectedOptionKeys?.length ?? 0;
          const version = config.version;
          return {
            text: optionCount === 0
              ? `Active setup · no payment options configured${version ? ` · v${version}` : ""}`
              : `Active setup · ${optionCount} payment option${optionCount === 1 ? "" : "s"}${version ? ` · v${version}` : ""}`,
            tone: "ok" as const,
          };
        })()
        : { text: "Live checkout setup editing not available yet", tone: "muted" };
  // The window travels as ?days= so the list is filtered by the same calendar days the tiles count.
  // A client-computed `from` was half a day wider than the totals above it.
  const rangeQs = `days=${days}`;

  return (
    <div className="home-ref">
      <div className="welcome">
        <div>
          <h1>{greeting()}{firstName ? `, ${firstName}` : ""}</h1>
          <p>
            {showSetup ? (
              "Welcome to Nelabs. Your workspace is ready — here are the steps to start taking live payments."
            ) : (
              <>
                Here’s how your payments performed in the last {days} days{testMode ? ", in test mode" : ""}.
                {res.data?.generatedAt && (
                  <span className="freshness" title={new Date(res.data.generatedAt).toLocaleString()}>
                    {" "}· Updated {new Date(res.data.generatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                  </span>
                )}
              </>
            )}
          </p>
        </div>
        {!showSetup && (
          <div className="range" role="group" aria-label="Reporting period">
            {RANGES.map((d) => (
              <button key={d} type="button" className="range-btn" aria-pressed={days === d}
                onClick={() => update({ days: String(d) })}>
                Last {d} days
              </button>
            ))}
          </div>
        )}
      </div>

      {showSetup && st && (
        <FreshSetup
          status={{ businessProfileComplete: Boolean(st.businessProfileComplete), teamMembers: Number(st.teamMembers),
            verifiedProviders: Number(st.verifiedProviders) }}
        />
      )}

      {!showSetup && <HomeSpotlight studioStatus={studioStatus} />}

      {!showSetup && <nav className="quick" aria-label="Quick actions">
        <Link className="quick-tile" to="/checkout">
          <span className="qi" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          </span>
          <span className="qt-copy"><strong>Take a payment</strong><span>Send a payment link or record one</span></span>
        </Link>
        <Link className="quick-tile" to="/connectors/payment-processors">
          <span className="qi" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M5 2v4M11 2v4M4 6h8v3a4 4 0 0 1-8 0zM8 13v3" /></svg>
          </span>
          <span className="qt-copy"><strong>Connect a provider</strong><span>Choose a processor and paste its keys</span></span>
        </Link>
        <Link className="quick-tile" to="/verification">
          <span className="qi" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M9 12l2 2 4-4" /><circle cx="12" cy="12" r="9" /></svg>
          </span>
          <span className="qt-copy"><strong>Verify a payment</strong><span>Submit or check a UTR</span></span>
        </Link>
        <Link className="quick-tile" to="/reconciliation">
          <span className="qi" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M4 7h12l-3-3M20 17H8l3 3" /></svg>
          </span>
          <span className="qt-copy"><strong>Reconcile</strong><span>Match a settlement file</span></span>
        </Link>
      </nav>}

      {res.state === "loading" && (
        <div className="card"><LoadingState rows={6} label="Loading your payment activity…" /></div>
      )}

      {res.state === "error" && (
        <ErrorState title="We could not load your overview" message={res.error ?? "unknown error"} onRetry={res.reload} />
      )}

      {res.state === "empty" && !showSetup && (
        <div className="card">
          <EmptyState
            title={`No payments in the last ${days} days`}
            body="Volume, success rate and provider performance appear once your first payment arrives."
            action={<Link className="btn btn-primary" to="/payments">Go to payments</Link>}
          />
        </div>
      )}

      {(res.state === "full" || res.state === "partial") && res.data && (() => {
        const d = res.data;
        const named = d.kpis.succeeded.count + d.kpis.failed.count + d.kpis.pending.count + d.kpis.reversed.count;
        const undecided = Math.max(0, d.kpis.count - named) + d.kpis.pending.count;
        const otherStates = undecided - d.kpis.pending.count;
        const partial = d.providers.length === 0 && d.kpis.count > 0;
        const series = d.trend.map((t) => (metric === "count" ? t.count : t.volume));
        const peak = Math.max(...series, 0);
        const activeDays = series.filter((v) => v > 0).length;

        return (
          <>
            {d.truncated && (
              <div className="partial-note" role="status">
                <strong>Partially loaded.</strong> These figures cover {countOf(d.kpis.count)} of {countOf(d.ledgerTotal ?? 0)} payments
                in the period; the rest could not be read, so the totals are partial — not final.
              </div>
            )}
            {(d.undated ?? 0) > 0 && (
              <div className="partial-note" role="status">
                <strong>Partially loaded.</strong> {countOf(d.undated ?? 0)} payments carry no timestamp, so they are not counted in this period.
              </div>
            )}
            {partial && (
              <div className="partial-note" role="status">
                <strong>Partially loaded.</strong> Provider breakdown could not be loaded. The totals below are complete.
              </div>
            )}

            <div className="sec-head">
              <h2>Payments overview</h2>
              <p>Last {days} days — every payment, including the ones that later failed.</p>
            </div>

            <section className="kpi-grid" aria-label="Key figures">
              {(() => {
                const prev = d.previous;
                const volChange = prev ? pctChange(d.kpis.volume, prev.volume) : null;
                const countChange = prev ? pctChange(d.kpis.count, prev.count) : null;
                const rateChange = prev && prev.successRate !== null && d.kpis.successRate !== null
                  ? (d.kpis.successRate - prev.successRate) * 100 : null;
                const refundChange = prev ? pctChange(d.refunds.amount, prev.refunds.amount) : null;
                return (
                  <>
                    <KpiCard tone="blue" label="Processed Volume" value={d.kpis.volume} format={moneyCompact}
                      meta="Includes payments that later failed"
                      to={`/payments?${rangeQs}&sort=amount_desc`} testId="kpi-volume"
                      change={volChange === null ? null : { value: volChange, unit: "percent", favourable: volChange >= 0 }}
                      visual={<VolumeArea values={d.trend.map((t) => t.volume)} tone="blue" />} />

                    <KpiCard tone="green" label="Success Rate" value={d.kpis.successRate} format={(n) => percent(n)}
                      meta={`of ${countOf(d.kpis.decided)} decided payments`}
                      to={`/payments?status=DECIDED&${rangeQs}`} testId="kpi-rate"
                      change={rateChange === null ? null : { value: rateChange, unit: "pp", favourable: rateChange >= 0 }}
                      visual={<RateRing rate={d.kpis.successRate} />} />

                    <KpiCard tone="purple" label="Payments" value={d.kpis.count} format={(n) => countOf(Math.round(n))}
                      meta={`Last ${days} days`}
                      to={`/payments?${rangeQs}`} testId="kpi-count"
                      change={countChange === null ? null : { value: countChange, unit: "percent", favourable: countChange >= 0 }}
                      visual={<PaymentBars values={d.trend.map((t) => t.count)} />} />

                    <KpiCard tone="orange" label="Refunded" value={d.refunds.amount} format={moneyCompact}
                      meta={`${countOf(d.refunds.count)} refunds${refunds.data?.summary?.ambiguous ? ` · ${countOf(refunds.data.summary.ambiguous)} unresolved` : ""}`}
                      to="/refunds" testId="kpi-refunds"
                      change={refundChange === null ? null : { value: refundChange, unit: "percent", favourable: refundChange <= 0 }}
                      visual={<VolumeArea values={d.trend.map((t) => t.refunded)} tone="orange" />} />
                  </>
                );
              })()}
            </section>

            {(() => {
              const items = [
                { key: "undecided", tone: "warn", icon: "!", title: "Undecided payments",
                  why: "Created but never reached a final state", scope: "window",
                  count: undecidedQueue.state === "error" ? null : (undecidedQueue.data?.total ?? null),
                  to: `/payments?status=UNDECIDED&${rangeQs}`, action: "Review" },
                { key: "failed", tone: "bad", icon: "×", title: "Failed payments",
                  why: "Attempts the provider declined", scope: "window",
                  count: d.kpis.failed.count, to: `/payments?status=FAILED&${rangeQs}`, action: "Inspect" },
                { key: "refunds", tone: "", icon: "↻", title: "Refunds unresolved",
                  why: "Outcome unknown or awaiting the provider", scope: "now",
                  count: refunds.state === "error" ? null : (refunds.data?.summary?.ambiguous ?? 0),
                  to: "/refunds?state=ambiguous", action: "Check" },
                { key: "verify", tone: "", icon: "✓", title: "Awaiting verification",
                  why: "Payments that need a UTR check", scope: "now",
                  count: verify.state === "error" ? null : (verify.data?.report?.total ?? 0),
                  to: "/verification", action: "Verify" },
              ];
              const known = items.every((i) => i.count !== null);
              // Two scopes, never summed into one figure: the payment queues are this period's,
              // while refunds and the verification queue are open right now regardless of period.
              const inWindow = items.filter((i) => i.scope === "window").reduce((n, i) => n + (i.count ?? 0), 0);
              const openNow = items.filter((i) => i.scope === "now").reduce((n, i) => n + (i.count ?? 0), 0);
              const total = inWindow + openNow;
              return (
                <section className="panel attention-panel" aria-label="Needs attention">
                  <div className="panel-head">
                    <div>
                      <h2>Needs attention</h2>
                      <p>
                        {!known
                          ? "One queue could not be read, so this list is incomplete — not empty."
                          : total === 0
                            ? "Nothing is waiting on a person right now."
                            : `${countOf(inWindow)} in the last ${days} days, and ${countOf(openNow)} open now. Each count opens exactly that list.`}
                      </p>
                    </div>
                    {known && total === 0 && <span className="tag ok">All clear</span>}
                  </div>
                  <ul className="attention four">
                    {items.map((i) => (
                      <li key={i.key}>
                        <Link className="att-row" to={i.to} aria-label={`${i.action} ${i.title.toLowerCase()}`}>
                          <span className={`att-ic ${i.tone}`} aria-hidden="true">{i.icon}</span>
                          <div className="att-copy"><strong>{i.title}</strong><p>{i.why}</p></div>
                          <span className="att-scope">{i.scope === "window" ? `last ${days} days` : "open now"}</span>
                          <span className="att-count">{i.count === null ? "—" : countOf(i.count)}</span>
                          <span className="att-cta">{i.action} <span aria-hidden="true">›</span></span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })()}

            <div className="split">
              <section className="panel">
                <div className="panel-head">
                  <div>
                    <h2>Payment activity</h2>
                    <p>Daily volume and attempts, last {days} days.</p>
                  </div>
                  <div className="toggle" role="group" aria-label="Chart metric" hidden={peak === 0 || activeDays < 3}>
                    <button type="button" aria-pressed={metric === "volume"} className={metric === "volume" ? "on" : ""}
                      onClick={() => update({ metric: null })}>Volume</button>
                    <button type="button" aria-pressed={metric === "count"} className={metric === "count" ? "on" : ""}
                      onClick={() => update({ metric: "count" })}>Attempts</button>
                  </div>
                </div>

                {peak === 0 ? (
                  <div className="chart-empty">
                    <span className="ce-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                        <path d="M3 17l5-6 4 3 5-7 4 4" /><path d="M3 21h18" />
                      </svg>
                    </span>
                    <div>
                      <strong>No activity yet in the last {days} days</strong>
                      <p>
                        This chart draws itself from real payment attempts. Send a test payment and it will
                        appear here within seconds — no card details needed.
                      </p>
                    </div>
                    <Link className="btn-dark" to="/checkout">Create a test payment</Link>
                  </div>
                ) : activeDays < 3 ? (
                  <div className="chart-empty">
                    <span className="ce-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                        <path d="M4 19V5M4 19h16" /><path d="M7 15l3-4 3 2" />
                      </svg>
                    </span>
                    <div>
                      <strong>Too little activity for a trend</strong>
                      <p>
                        {countOf(d.kpis.count)} payment{countOf(d.kpis.count) === "1" ? "" : "s"} across {days} days.
                        Totals are exact; a line would imply a pattern that is not there yet.
                      </p>
                      <ul className="mini-stats">
                        <li><span>Attempted</span><strong>{moneyCompact(d.kpis.volume)}</strong></li>
                        <li><span>Payments</span><strong>{countOf(d.kpis.count)}</strong></li>
                        <li><span>Peak day</span><strong>{moneyCompact(peak)}</strong></li>
                      </ul>
                    </div>
                    <Link className="btn-outline" to="/payments">See the payments</Link>
                  </div>
                ) : (
                  <ActivityChart data={d.trend} metric={metric} />
                )}
              </section>

            </div>

            <div className="split even">
              <section className="panel">
                <div className="panel-head">
                  <div><h2>Provider performance</h2><p>Last {days} days, from your own payments.</p></div>
                  <Link className="view-all" to="/analytics/provider-health">Health →</Link>
                </div>
                {d.providers.length === 0 ? (
                  <p className="panel-empty">No provider activity in this period.</p>
                ) : (
                  <div className="table-wrap ref">
                    <table>
                      <thead>
                        <tr>
                          <th>Provider</th><th className="num">Payments</th><th className="num">Volume</th>
                          <th className="num col-detail">Succeeded</th><th className="num col-detail">Failed</th>
                          <th className="num">Success rate</th><th aria-label="Actions" />
                        </tr>
                      </thead>
                      <tbody>
                        {d.providers.map((p) => (
                          <tr key={p.provider}>
                            <td data-label="Provider"><strong>{p.provider}</strong></td>
                            <td className="num" data-label="Payments">{countOf(p.count)}</td>
                            <td className="num" data-label="Volume">{money(p.volume)}</td>
                            <td className="num col-detail" data-label="Succeeded">{countOf(p.succeeded)}</td>
                            <td className="num col-detail" data-label="Failed">{countOf(p.failed)}</td>
                            <td className="num" data-label="Success rate">{p.successRate === null ? "—" : percent(p.successRate)}</td>
                            <td className="num"><Link to={`/payments?provider=${encodeURIComponent(p.provider)}&${rangeQs}`}>View</Link></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="panel">
                <div className="panel-head">
                  <div><h2>Recent payments</h2><p>The five most recent in this period.</p></div>
                  <Link className="view-all" to={`/payments?${rangeQs}`}>View all →</Link>
                </div>
                {d.recent.length === 0 ? (
                  <p className="panel-empty">Nothing has arrived in this period yet.</p>
                ) : (
                  <div className="table-wrap ref">
                    <table>
                      <thead>
                        <tr>
                          <th>Payment</th><th>Status</th><th>Method</th><th>Provider</th>
                          <th className="num">Amount</th><th className="num">When</th><th aria-label="Open" />
                        </tr>
                      </thead>
                      <tbody>
                        {d.recent.slice(0, 5).map((r) => (
                          <tr key={r.id}>
                            <td className="mono" data-label="Payment"><Link className="truncate" title={r.id} to={`/payments/${encodeURIComponent(r.id)}`}>{r.id}</Link></td>
                            <td data-label="Status"><Pill status={r.status} testMode={testMode === true} /></td>
                            <td data-label="Method">{methodLabel(r.method)}</td>
                            <td data-label="Provider">{r.provider}</td>
                            <td className="num" data-label="Amount">{money(r.amount)}</td>
                            <td className="num" data-label="When" title={timestamp(r.createdAt)}>{relative(r.createdAt)}</td>
                          <td className="num">
                            <Link className="row-open" to={`/payments/${encodeURIComponent(r.id)}`} aria-label={`Open payment ${r.id}`}>›</Link>
                          </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>


          </>
        );
      })()}
    </div>
  );
}

/** Volume or attempts per day. Axes and a zero baseline, because a bare line lies. */
function ActivityChart({ data, metric }: { data: OverviewData["trend"]; metric: "volume" | "count" }) {
  const W = 660, H = 230, padL = 56, padR = 16, padT = 14, padB = 28;
  const values = data.map((t) => (metric === "count" ? t.count : t.volume));
  const max = Math.max(...values, 1);
  const niceMax = max <= 4 ? 4 : Math.ceil(max / 10) * 10;
  const stepX = (W - padL - padR) / Math.max(1, values.length - 1);
  const y = (v: number) => padT + (1 - v / niceMax) * (H - padT - padB);
  const pts = values.map((v, i) => [padL + i * stepX, y(v)] as const);
  const line = pts.map(([x, yy], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${yy.toFixed(1)}`).join(" ");
  const area = `${line} L${pts.at(-1)![0].toFixed(1)},${H - padB} L${padL},${H - padB} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(niceMax * f));
  const stride = Math.max(1, Math.ceil(data.length / 6));

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={`Payment ${metric === "count" ? "attempts" : "volume"} per day over ${data.length} days`}>
        <defs>
          <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--ref-blue)" stopOpacity="0.16" />
            <stop offset="100%" stopColor="var(--ref-blue)" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="#EEF0F4" strokeWidth="1" />
            <text x={padL - 10} y={y(t) + 4} textAnchor="end" className="axis">
              {metric === "count" ? t : moneyCompact(t)}
            </text>
          </g>
        ))}
        <path d={area} fill="url(#areaFill)" />
        <path d={line} fill="none" stroke="var(--ref-blue)" strokeWidth="2" strokeLinejoin="round" />
        {pts.map(([x, yy], i) => <circle key={i} cx={x} cy={yy} r="2" fill="var(--ref-blue)" />)}
        {data.map((t, i) => i % stride === 0 && (
          <text key={t.date} x={padL + i * stepX} y={H - 6} textAnchor="middle" className="axis">
            {new Date(t.date + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}
          </text>
        ))}
      </svg>
    </div>
  );
}
