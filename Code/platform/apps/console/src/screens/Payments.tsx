import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useApi, type Meta, type PaymentsPage } from "../api.js";
import {
  StatusPill, LoadingState, ErrorState, EmptyState, PartialBanner,
  money, countOf, timestamp, shortId, methodLabel, PageHead } from "../components.js";

const STATUSES = [
  ["all", "All statuses"], ["UNDECIDED", "Needs checking"], ["SUCCEEDED", "Succeeded"], ["FAILED", "Failed"],
  ["PENDING_VERIFICATION", "Checking"], ["PROCESSING", "Processing"],
  ["REQUIRES_ACTION", "Action needed"], ["CREATED", "Created"], ["REVERSED", "Reversed"],
] as const;

const PAGE_SIZES = [10, 25, 50, 100] as const;

export function Payments({ meta }: { meta: Meta | null }) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const fromPath = `${location.pathname}${location.search}`;

  const q = params.get("q") ?? "";
  const status = params.get("status") ?? "all";
  const provider = params.get("provider") ?? "all";
  const method = params.get("method") ?? "all";
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  // A link from the home page or an analytics tile carries ?days=30 rather than a date, so the
  // list selects exactly the set the tile counted. Show that window, or the filter looks
  // unexplained, and picking a date replaces it.
  const daysParam = Number(params.get("days"));
  const windowDays = Number.isFinite(daysParam) && daysParam >= 1 && daysParam <= 365 ? Math.floor(daysParam) : null;
  const sort = params.get("sort") ?? "created_desc";
  const page = Number(params.get("page") ?? 1) || 1;
  const pageSize = Number(params.get("pageSize") ?? 25) || 25;

  // Search is typed locally, then pushed to the URL once the typist pauses.
  const [search, setSearch] = useState(q);
  useEffect(() => { setSearch(q); }, [q]);
  useEffect(() => {
    const t = setTimeout(() => {
      if (search === q) return;
      update({ q: search, page: "1" });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  function update(next: Record<string, string | undefined>) {
    const merged = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v === undefined || v === "" || v === "all") merged.delete(k);
      else merged.set(k, v);
    }
    if (!("page" in next)) merged.set("page", "1");
    setParams(merged, { replace: true });
  }

  const query = params.toString();
  const res = useApi<PaymentsPage>(`/api/payments?${query}`, { isEmpty: (d) => d.total === 0 });

  const filtered = Boolean(q || status !== "all" || provider !== "all" || method !== "all" || from || to || windowDays);
  const clearing = () => setParams(new URLSearchParams(), { replace: true });

  return (
    <div className="payments-page">
      <PageHead />

      {/* Filters sit in one grid so every control shares a baseline and a width rule; the date
          range and the actions get their own row, separated by a rule, because they answer a
          different question than "which payments". */}
      <div className="card filter-card">
        <div className="filter-grid">
          <label className="field filter-search">
            <span>Search</span>
            <input className="input" value={search} placeholder="Payment id or reference"
              onChange={(e) => setSearch(e.target.value)} aria-label="Search payments" />
          </label>

          <label className="field">
            <span>Status</span>
            <select className="select" value={status} onChange={(e) => update({ status: e.target.value })}>
              {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>

          <label className="field">
            <span>Provider</span>
            <select className="select" value={provider} onChange={(e) => update({ provider: e.target.value })}>
              <option value="all">All providers</option>
              {(meta?.providers ?? []).map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>

          <label className="field">
            <span>Method</span>
            <select className="select" value={method} onChange={(e) => update({ method: e.target.value })}>
              <option value="all">All methods</option>
              <option value="upi_collect">UPI collect</option>
              <option value="upi_intent">UPI intent</option>
              <option value="card">Card</option>
            </select>
          </label>
        </div>

        <div className="filter-foot">
          <div className="filter-range">
            <span className="filter-label">Date range</span>
            <div className="range-inputs">
              <label className="field">
                <span>From</span>
                <input className="input" type="date" value={from}
                  onChange={(e) => update({ from: e.target.value, days: undefined })} aria-label="From date" />
              </label>
              <span className="range-dash" aria-hidden="true">–</span>
              <label className="field">
                <span>To</span>
                <input className="input" type="date" value={to} onChange={(e) => update({ to: e.target.value })} aria-label="To date" />
              </label>
            </div>
          </div>

          <div className="filter-actions">
            {!windowDays && !filtered && <span className="filter-hint">Filters apply as you change them</span>}
            {windowDays && (
              <button type="button" className="chip chip-on" onClick={() => update({ days: undefined })}
                title="Remove the window and show every payment">
                Last {windowDays} days ✕
              </button>
            )}
            {filtered && <button className="btn btn-secondary btn-sm" onClick={clearing}>Clear filters</button>}
          </div>
        </div>
      </div>

      {status === "PENDING_VERIFICATION" && (
        <div className="banner banner-info" role="note" style={{ marginTop: 14 }}>
          <div>
            Payments waiting for verification have no confirmed outcome. Open one and use{" "}
            <strong>Verify with provider</strong>; verification reads the provider and never re-attempts the payment.
          </div>
        </div>
      )}

      <div style={{ marginTop: "var(--space-4)" }}>
        {res.state === "loading" && <div className="card"><LoadingState rows={8} label="Loading payments…" /></div>}

        {res.state === "error" && (
          <ErrorState title="We could not load your payments" message={res.error ?? "unknown error"}
            onRetry={res.reload} />
        )}

        {res.state === "empty" && (
          <div className="card">
            <EmptyState
              title={filtered ? "No payments match these filters" : "No payments yet"}
              body={filtered
                ? "Nothing in this range matches. Widen the dates or clear the filters."
                : "Payments appear here as soon as your first one is created."}
              action={filtered
                ? <button className="btn btn-secondary" onClick={clearing}>Clear filters</button>
                : undefined}
            />
          </div>
        )}

        {res.state === "full" && res.data && (
          <>
            {res.data.truncated && (
              <PartialBanner
                what={`Counts cover ${countOf(res.data.total)} of ${countOf(res.data.ledgerTotal ?? 0)} payments. The rest could not be read, so this list is partial.`}
              />
            )}
            <div className="table-toolbar">
              <div className="tt-count">
                <strong>{countOf(res.data.total)}</strong>
                <span className="hint">
                  payments{filtered ? " matching" : ""}
                  {res.data.total > 0 && (
                    <> · showing {countOf((res.data.page - 1) * res.data.pageSize + 1)}–{countOf(Math.min(res.data.page * res.data.pageSize, res.data.total))}</>
                  )}
                </span>
              </div>
              <label className="tt-sort">
                <span className="hint">Sort</span>
                <select className="select" value={sort} onChange={(e) => update({ sort: e.target.value })}>
                  <option value="created_desc">Newest first</option>
                  <option value="created_asc">Oldest first</option>
                  <option value="amount_desc">Amount high → low</option>
                  <option value="amount_asc">Amount low → high</option>
                  <option value="status">Status</option>
                </select>
              </label>
            </div>

            <div className="table-wrap payments-table">
              <table>
                <thead>
                  <tr>
                    <th>Payment</th><th>Created</th><th>Status</th><th>Method</th>
                    <th>Provider</th><th className="col-detail">Reference</th>
                    <th className="num">Amount</th><th className="num col-detail">Refunded</th><th className="num">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {res.data.rows.map((r) => (
                    <tr key={r.id}>
                      <td className="mono" data-label="Payment"><Link to={`/payments/${r.id}`} state={{ from: fromPath }} title={r.id}>{shortId(r.id)}</Link></td>
                      <td data-label="Created" title={timestamp(r.createdAt)}>{timestamp(r.createdAt)}</td>
                      <td data-label="Status"><StatusPill status={r.status} /></td>
                      <td data-label="Method">{methodLabel(r.method)}</td>
                      <td data-label="Provider">{r.provider}</td>
                      <td className="mono col-detail" data-label="Reference">{r.reference || "—"}</td>
                      <td className="num" data-label="Amount">{money(r.amount)}</td>
                      <td className="num col-detail" data-label="Refunded">{r.refunded > 0 ? money(r.refunded) : "—"}</td>
                      <td className="open-cell" data-label="Open"><Link to={`/payments/${r.id}`} state={{ from: fromPath }}>Open</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pager pager-card">
              <span className="hint">
                Page {countOf(res.data.page)} of {countOf(res.data.pages)} · {countOf(res.data.total)} payments
              </span>
              <div className="row">
                <label className="field" style={{ flexDirection: "row", alignItems: "center", gap: "var(--space-2)" }}>
                  <span className="hint">Rows</span>
                  <select className="select" value={String(pageSize)} onChange={(e) => update({ pageSize: e.target.value, page: "1" })} aria-label="Rows per page">
                    {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                {/* 800 pages of Previous/Next is not navigation, it is a treadmill. */}
                <button className="btn btn-secondary btn-sm" disabled={res.data.page <= 1}
                  onClick={() => update({ page: "1" })}>First</button>
                <button className="btn btn-secondary btn-sm" disabled={res.data.page <= 1}
                  onClick={() => update({ page: String(res.data!.page - 1) })}>Previous</button>
                <input className="input" style={{ minWidth: "88px", width: "88px", minHeight: "32px" }} type="number"
                  min={1} max={res.data.pages} defaultValue={res.data.page} key={res.data.page}
                  aria-label="Go to page"
                  onKeyDown={(e) => { if (e.key === "Enter") update({ page: String(Math.min(res.data!.pages, Math.max(1, Number((e.target as HTMLInputElement).value) || 1))) }); }} />
                <button className="btn btn-secondary btn-sm" disabled={res.data.page >= res.data.pages}
                  onClick={() => update({ page: String(res.data!.page + 1) })}>Next</button>
                <button className="btn btn-secondary btn-sm" disabled={res.data.page >= res.data.pages}
                  onClick={() => update({ page: String(res.data!.pages) })}>Last</button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
