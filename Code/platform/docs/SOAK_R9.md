# R9 soak — monitoring criteria

Started **2026-12-09**. Ten wall-clock days. Retirement is not authorised until this
completes; the old surface stays running throughout as the rollback path.

## What is measured, daily

`infra/ci/soak.sh` (scheduled 09:00, job `772c55e376c1`) records one row per day in
`Reports/soak/soak_log.csv`:

| Check | Passes when |
|---|---|
| Console health + 10 endpoints | each answers 2xx, or a deliberate 401/404/422 — never a 5xx |
| Latency | under 1500 ms per probe; slower days are flagged separately |
| 5xx in the console log | zero. A route can answer while another throws. |
| Parity | `check_parity.sh` still exits 0 — a route can disappear in a deploy |
| Rollback surface | `services/bff` on `:8788` answers `/healthz` |

Verdicts: **green**, **green-but-slow**, **not-green**. A day that cannot be measured is
**not green** — absence of data is not evidence of health.

## Green means

Ten consecutive days at green, with no P1 and no unresolved regression found outside the
probes. A single not-green day resets the count only if it was caused by the console; a
monitoring failure (laptop asleep, script error) is recorded as unmeasured and does not
flatter the result.

## Pre-condition nobody should skip

The console (`:8787`) and platform (`:8091`) must actually keep running. Both are started
as foreground `tsx` processes under `nohup`; if the machine sleeps or the process exits,
the monitor will report **not-green** — correctly. Restart them and the next day resumes.
If downtime exceeds a few hours, extend the soak by the number of days lost rather than
pretending the run was continuous.

## Rollback triggers during the soak

Roll back to `:8788` immediately, without waiting for approval, if any of these occur:

1. A merchant cannot see or create a payment, refund, or permission.
2. Any 5xx on a read path that persists after one restart.
3. Money-related display disagrees with the platform (`GET /api/payments` on both).
4. Authorisation behaves differently: a viewer can write, or a tenant sees another's row.

Rollback is a hostname/port change only. Same database, no schema change, nothing written
by the console that the platform did not validate. See `docs/MIGRATION_R9.md` §4.

## Deliberately outside the soak

These are pending on someone else, and are tracked separately so they do not get lost in
a green soak report:

- **Provider permission with real evidence** — until it exists, checkout correctly refuses
  and no live payment can be taken. A green soak does not mean "payments work"; it means
  "the console is stable".
- **Real settlement file** — reconciliation runs against a documented column shape. Its
  column aliases are unverified against an actual provider export.

## Stopping

The job stops itself after 10 runs. Retirement then needs:
- [ ] 10 days measured, all green or justified
- [ ] sponsor approval in writing
- [ ] the redirect from old paths installed
