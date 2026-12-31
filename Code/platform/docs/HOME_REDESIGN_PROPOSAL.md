# Home Dashboard redesign — proposal

**Status:** proposal only. No code changed, no schema change, no payment-flow change.
**Inputs:** the four supplied screenshots are all of the current Nelabs app (Home top, Amount
metrics, Trends, Provider performance + Recent payments). There is no external reference in
them, so the target is Hyperswitch-grade craft plus a merchant-first story.

---

## 1 · Proposed page layout

One scrolling page, three vertical zones, a 12-column grid inside the content area.

```
┌ rail ┬ sidebar ─┬──────────────────────────────────────────────────────────┐
│  55  │   300    │  sub-header (sticky, 56px)                               │
│      │          │  [Merchant ▾]        [TEST MODE]      [period] [⋯] [↻]   │
│      │          ├──────────────────────────────────────────────────────────┤
│      │          │  ① Welcome + period            ← greeting, 26px          │
│      │          │     Good morning, tnt_a · Last updated 10:42             │
│      │          ├──────────────────────────────────────────────────────────┤
│      │          │  ② Mode banner (only when needed)                        │
│      │          │     TEST MODE · sandbox data · no real money             │
│      │          ├──────────────────────────────────────────────────────────┤
│      │          │  ③ Quick actions    [Take a payment] [Connect provider]  │
│      │          │                     [Verify a payment] [Reconcile]       │
│      │          ├──────────────────────────────────────────────────────────┤
│      │          │  ④ Payment overview  4 primary KPIs  (2×2 at ≤1024)      │
│      │          │     volume · success · payments · needs attention        │
│      │          │    secondary row (collapsed by default): ticket, refunds │
│      │          ├──────────────────────────────────────────────────────────┤
│      │          │  ⑤ Activity      chart 2/3          summary 1/3          │
│      │          │     volume / count / rate toggle    totals, peak, avg    │
│      │          ├──────────────────────────────────────────────────────────┤
│      │          │  ⑥ Needs attention   list, only real signals             │
│      │          ├──────────────────────────────────────────────────────────┤
│      │          │  ⑦ Provider performance   table + "routing gaps" note    │
│      │          ├──────────────────────────────────────────────────────────┤
│      │          │  ⑧ Recent payments   table of 5, View all                │
│      │          └──────────────────────────────────────────────────────────┘
```

**Rhythm.** Section gap 48px, card gap 20px, card padding 24px, radius 12px, borders
`#E4E3EC`, page gutter 32px. Type scale: greeting 26/600, section title 18/600, KPI value
32/600, body 14, meta 13, table 13. One accent blue (`#0F6BEE`), one warning amber, one
success green, semantic red only for failed.

**What this removes.** The separate "Amount metrics" section (absorbed into the KPI row), the
36px headings that dominated, the explanatory math paragraph, and the duplicate filter row —
period and mode move into the sticky sub-header so they are always reachable.

---

## 2 · Section-by-section UX

### ① Welcome + reporting period
`Good morning` + merchant name on one line, muted. Right side: the period control as a
segmented `7 / 30 / 90 / Custom` and a `Last updated 10:42` line from `generatedAt`.
- Time-of-day greeting only, no invented name.
- Period selection is persisted in `?days=` (already true) and visible everywhere.
- Custom range is a later addition; do not ship a dead "Custom" option — render only 7/30/90
  until the API accepts explicit dates.

### ② Mode banner — Test vs Live
Two distinct surfaces, never mixed:
- **Sandbox:** persistent slim banner `TEST MODE — sandbox data, no real money moves`, plus a
  `TEST` chip in the sub-header, and a subtle diagonal watermark behind the KPI row.
- **Live but closed:** amber alert with the reason and one action (`Connect a provider`).
- **Live and open:** no banner at all — absence is the good state.
Copy never says "live" when the credential mode is test. The word "Live" is reserved for a
verified live credential; sandbox says "Test".

### ③ Quick actions
Four tiles, icon + label + one-line purpose, equal weight, all keyboard reachable:
`Take a payment` → /checkout · `Connect a provider` → /onboarding · `Verify a payment` →
/verification · `Reconcile` → /reconciliation.
- Disabled tiles show *why* (`Connect a provider first`) instead of disappearing.
- On sandbox, every tile carries a small `TEST` chip.
- This is the section the current page lacks entirely: the two things a new merchant must do
  are buried in the sidebar.

### ④ Payment overview (KPIs)
Four primary cards, one row at ≥1280, 2×2 below:
| Card | Value | Meta | Destination |
|---|---|---|---|
| Processed volume | ₹ | period · δ vs prior period or "no prior period" | payments, sorted by amount |
| Success rate | % | `of N decided` | payments filtered to decided |
| Payments | count | `N succeeded · N failed` | payments, all |
| Needs attention | count | `N failed · N awaiting · N undecided` | the union, not one bucket |

Secondary row, collapsed behind `More metrics`: average ticket, refunded, decided count.
**Rule:** every number on a card equals the row count of the page it opens — enforced by test,
not by eye. Sparklines on all four or on none; no card gets one "because it fit".

### ⑤ Activity and trends
One chart, 2/3 width, with a 1/3 summary strip (period total, peak day, average daily).
- Metric toggle: Volume / Payments / Success rate — same chart frame, no layout shift.
- Real axes, ₹ formatting, hover tooltip with date + value + count, and a zero baseline.
- **Low data:** fewer than 3 non-zero days → replace the line with a "Not enough activity to
  show a trend yet" explainer and keep the totals. A line through one spike is not a trend.
- **Empty:** "No payments in this period" + the period control, not a blank frame.

### ⑥ Needs attention
Only actionable, only real:
- Failed payments (count + amount, link to filtered list)
- Awaiting verification (count, link)
- Undecided / created never completed (count, link — the fix from Stage 1)
- Refunds stuck (count, link)
Each row: label, count, one-line reason, chevron. If all zero: a single calm line
`Nothing needs you right now` with the timestamp it was checked. No placeholder rows.

### ⑦ Provider performance
Table: provider · payments · volume · succeeded · failed · success rate (with its base) · view.
- **`unrouted` is not a provider.** It moves to a separate one-line "Routing gaps: 1 payment
  had no provider to route to" note with its own link, because showing it in a provider table
  implies a provider exists.
- Success rate shows `—` when decided = 0, never 0.0% (0% claims a failure that did not happen).
- Right-align all numerics, tabular figures.
- Empty: "No provider activity in this period."

### ⑧ Recent payments
Five rows: short reference, status chip, method, provider, amount (right-aligned), relative
time (absolute on hover), row → detail.
- **Sandbox rows carry a `TEST` badge** in the status cell, always.
- Status chips: neutral (created), blue (processing), amber (awaiting), red (failed), green
  (succeeded), grey (reversed) — text always present, colour never the only signal.
- Header action `View all →`; empty state explains what will appear here.

---

## 3 · Component changes

| Component | Change |
|---|---|
| `AppShell` sub-header | New: merchant selector, mode chip, period, refresh, overflow menu. Replaces the per-page filter row. |
| `ModeBanner` | New. Three states: sandbox / live-closed / live-open (renders nothing). |
| `QuickAction` | New. Icon, label, hint, optional `TEST` chip, disabled-with-reason. |
| `KpiCard` | Rework: value 32, label above value, meta below, optional delta, optional spark, optional `TEST` chip; single height across rows. |
| `SectionHeader` | New: 18/600 title, optional action slot, optional one-line description (max one). |
| `TrendChart` | Rework: axes, baseline, tooltip, metric toggle, low-data and empty states. |
| `AttentionList` | New: rows with count + reason + link; zero state. |
| `DataTable` | Align numeric columns right, tabular figures, status chip cell, row hover, mobile scroll. |
| `StatusChip` | Centralise status → label + tone + optional `TEST`. |
| `Skeleton`, `ErrorState`, `EmptyState` | Per-section, not page-level, so one failing section does not blank the page. |

Removed: `AmountMetrics` section, the math explainer paragraph, duplicated range buttons in
two places, decorative sparklines on arbitrary cards.

---

## 4 · Required API/data changes (additive only)

| Need | Change | Notes |
|---|---|---|
| Test vs live separation | `mode: "test" \| "live"` on payments and on `/api/overview`; overview takes `?mode=` | No schema change: derive from the existing credential/tenant environment; the field is a view concern |
| Every figure traceable | `/api/overview` returns `sources: { kpis, trend, providers, recent }` counts | Lets a test assert card == list |
| Provider vs routing gap | `providers[]` excludes `unrouted`; new `routingGaps: { count, amount }` | Already detectable from existing rows |
| Freshness | `generatedAt` surfaced in the sub-header | Field exists, unused |
| Needs attention union | `/api/payments?status=UNDECIDED` exists (Stage 1); add `attention=1` union filter | Optional; can compose from existing filters |
| Success-rate base | `decided` per provider row | Computed today, needs surfacing per row |

**Not doing:** no new tables, no change to payment creation, routing or reconciliation. If
`mode` cannot be derived honestly, the banner says "mode unknown" rather than guessing live.

---

## 5 · Responsive behaviour

| Width | Layout |
|---|---|
| ≥1440 | 12-col; KPIs 4-across; chart 2/3 + summary 1/3; tables full |
| 1280–1439 | KPIs 4-across; chart 3/4 + summary 1/4 |
| 1024–1279 | KPIs 2×2; quick actions 2×2; chart full width, summary below as 3 inline stats |
| 768–1023 | Sidebar becomes drawer; single column; tables scroll horizontally with the reference column pinned |
| <768 | One column; KPI values 28px; quick actions stacked 2×2; chart height 200px; sub-header wraps to two rows with period on the second |

No horizontal page scroll at any width; tables scroll inside their card only. Touch targets
≥44px on the drawer and quick actions.

---

## 6 · Acceptance criteria and test cases

**AC-1 Every KPI links to exactly its own records**
Card value = `total` of the destination list, for each of the four cards, at 7/30/90 days.
Test: fixture ledger → render Home → click each card → assert count.

**AC-2 Sandbox and live never mix**
On a test-mode tenant: every payment row shows `TEST`, the banner is present, and no element
claims "Live". On a live tenant: no `TEST` chips anywhere.
Tests: mode banner per state; chip presence; a mixed feed must render as an error, not merge.

**AC-3 No fabricated performance**
Provider rows only contain providers present in the ledger; `unrouted` appears as a routing
gap; success rate is `—` when decided = 0.
Test: fixture with 0 decided → expect `—`; fixture with `unrouted` → expect it excluded and
counted in gaps.

**AC-4 Honest states**
Loading: skeletons per section, no zeros, no "0 payments" text.
Empty: each section explains what will appear.
Error: one failing section shows its own error + retry; other sections still render.
Low data: chart shows the explainer instead of a one-point line.
Tests: four existing state tests extended per section.

**AC-5 Accessibility**
All text ≥4.5:1 at its size (captions included); status conveyed by text as well as colour;
focus ring visible on cards, tiles, table rows; headings in order `h1 → h2` per section;
chart has an accessible summary (`aria-label` + data table fallback).

**AC-6 Responsive**
At 1512/1280/1024/768/390: no horizontal page scroll, no clipped text, KPIs reflow as
specified, drawer opens/closes, tables scroll within their card.
Tests: geometry assertions at each width (as used for the existing parity work).

**AC-7 Period and freshness**
Changing period updates every section and the URL; refresh preserves the period; the
`Last updated` line moves on each fetch.

**AC-8 No regression**
Existing 102 console tests, 371 platform tests and 8 gates stay green; no schema migration;
payment creation, routing and refund paths untouched.

---

## Suggested delivery order (after approval)

1. Shell: sub-header (period + mode chip) and `ModeBanner`
2. Quick actions
3. KPI row rework + AC-1
4. Activity chart + summary
5. Needs attention, provider table + routing gap
6. Recent payments with `TEST`
7. States and responsive passes
8. Screenshot set at 1512 + 1280 + 390, tests, gates, commit

Each step ships with its own tests and a screenshot; review gate between steps, as in Stage 1.
