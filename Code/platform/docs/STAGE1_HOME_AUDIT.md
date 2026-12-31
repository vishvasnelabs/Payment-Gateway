# Stage 1 audit — Home Dashboard

Read-only audit, 2026-12-10. Nothing was changed. Evidence: `Reports/stage1_audit_2026-12-10/home_before.png`,
live measurements at 1512×982@2×, and API responses from the running platform.

Reference: Hyperswitch Control Center home. Measured from the supplied screenshot: 32px greeting
with 18px subcopy, 32px section headings, cards at y≈345, 32px card padding, ~56px between blocks,
2-column card grid, 48px CTAs, test-mode strip at the top of the content.

---

## P0 — wrong information or dead ends

**1 · "Needs checking 1" opens a page with 0 payments.**
The card counts pending **and** undecided (`CREATED`), but links to `?status=PENDING_VERIFICATION`.
Verified: card says 1; that filter returns `total 0`; the ledger has `FAILED` + `CREATED`.
A merchant clicking the number sees nothing, and concludes the dashboard is lying.
*Fix:* link to the union the number represents, or split the card into two with separate links.

**2 · A test permission can no longer prove anything on Home.**
After `f1e2c08` (silence = live), routing never passes a mode, so a test-mode connection shows
"payments closed" and the Home KPIs stay at zero even though checkout is legitimately open in test.
This is the next stage's blocker, listed here because it is visible on this screen.

## P1 — visible defects

**3 · KPI captions fail contrast.** `#99A0AE` on white = **2.63:1**; AA needs 4.5 at 13px.
Labels (`#525866`, 7.13) and the amber banner (`#7A4A00` on `#FFF6E5`, 6.97) both pass, so the
regression is isolated to `.kpi .meta`.

**4 · Sparklines exist on 2 of 9 cards.** Total payments and Attempted volume have them; the other
seven have empty lower-right space. They carry no baseline, scale or label, so the one visible spike
cannot be read. Either every card gets one with the same treatment, or none do.

**5 · The critical state is quieter than the greeting.** "no provider permitted — payments closed"
is a 13px amber pill in the header, while "Good morning" is 32px/600. On a screen whose only job is
telling the merchant whether money can move, the warning should win.

**6 · Section titles are `<div>`, not headings.** Document order is `H1` greeting → then four `H2`s
inside cards (Processed volume, Needs attention, Provider performance, Recent payments).
"Payments overview", "Amount metrics" and "Trends" are invisible to screen readers and to the
outline, so the page reads as five unrelated H2s.

**7 · "Add filters" is a link to `/payments`, not a filter.** It sits next to the date range and
looks like it opens a filter panel. Clicking it leaves Home. Either open a filter sheet here or
rename it to "Filters on Payments".

**8 · Rows don't share a baseline.** The `Add filters` chip and the range control are in one flex
row but different heights, so their text does not align. Reference keeps every control on one
optical line.

## P2 — rhythm and completeness

**9 · Two card grids, two heights.** Overview cards are 177px; Amount metrics cards are 196px
because their captions wrap. Same component, two heights, stacked vertically — reads as an accident.

**10 · The page is 2,376px tall against a 982px viewport.** KPIs are visible; Trends starts at
y=1450 and Provider performance / Recent payments are below that. The reference front-loads its
content; ours needs three screens before anything but counts.

**11 · No quick actions.** The reference's home cards are the two things a new merchant does:
connect a processor, try checkout. We have both screens (`/onboarding`, `/checkout`) and neither is
reachable from Home. With payments closed, this is the screen where the action belongs.

**12 · Two KPIs point at the same place.** Total payments and Attempted volume both link to
`/payments?from=…`. One of them should carry the distinction (volume sorted by amount, count
filtered to all states).

**13 · No "as of" timestamp.** `/api/overview` returns `generatedAt`; Home never shows it. On a
soak where services have been restarted, a merchant cannot tell fresh numbers from stale ones.

**14 · Refresh is a full page reload.** It keeps the range (it is in the URL) but resets scroll and
any in-page state; the KPI fetch has a reload path that would have been cheaper.

## Verified working (do not touch)

| Check | Result |
|---|---|
| Greeting, heading and section sizes | 32px / 18px / 32px — matches the reference |
| Card padding, radius, figure size | 32px, 12px, 40px |
| 3-column grid, equal heights in a row | 348px each, all 177px |
| Date range | in `?days=`, survives refresh and back |
| Range buttons | `aria-pressed` correct, figures update |
| KPI links | carry the range into the payments list |
| Empty state | "No payments in the last N days" only when genuinely empty |
| Error state | real 502 renders the message + retry, never zeros |
| Overflow | none at 1512 / 1280 / 1024 |
| Keyboard focus | visible 2px ring on nav links |

## Suggested order for Stage 1 fixes

1. #1 dead-end link (wrong information — worst kind)
2. #3 contrast, #5 prominence of the closed-payments state
3. #6 heading semantics, #4 sparkline consistency
4. #9 heights, #8 baseline, #12 duplicate destination
5. #7/#11 quick actions and honest filter affordance
6. #10/#13/#14 density, freshness, refresh
