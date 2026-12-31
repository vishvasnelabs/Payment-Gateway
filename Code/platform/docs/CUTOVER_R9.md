# R9 cutover — exact steps

Nothing here is deployed. The redirect map is written and verified; the retirement script
exists and refuses to run. Retirement waits for **10 green soak days and written approval**.

---

## 1 · What will be redirected

`infra/cutover/redirects.json` — 12 rules from old `/dashboard/*` paths to new routes, plus
a fallback so an unmatched old path lands on the dashboard rather than a 404.

Verified by `node infra/cutover/check_redirects.mjs` (dry run, reads only):

```
rules            12
console routes   27
sections covered 12
unverified       0 of 12   <- sources verified against the old build
land on 'not built' 4: Analytics, Routing rules, Settings, Team
NO EQUIVALENT      1: Disputes (/dashboard/disputes)
SAFE TO DEPLOY
```

### How the sources were verified

The old console generates its navigation at runtime, so there are no route literals in
its ReScript source. The paths were taken from the strings compiled into its own bundle
(`apps/console-hs/dist/hyperswitch/*.js`), which is the same code the browser executes:

| Old path | Evidence in the build |
|---|---|
| `/dashboard/home` | `/home` |
| `/dashboard/payments` | `/payments` |
| `/dashboard/payments/:id` | `"/payments/"+payment_id` (detail is concatenated, so it appears as a dynamic path) |
| `/dashboard/refunds` | `/refunds` |
| `/dashboard/connectors` | `/connectors` |
| `/dashboard/analytics` | `/analytics` |
| `/dashboard/routing/rules` | `/routing/rules` |
| `/dashboard/developer-api-keys` | `/developer-api-keys` |
| `/dashboard/settings` | `/settings` |
| `/dashboard/users` | `/users` |
| `/dashboard/disputes` | `/disputes` |

The app is served under `/dashboard`, so each becomes `/dashboard<path>`.

### Four paths from the first draft did not exist

Removed rather than redirected, and recorded in the map's `dropped` list:

- `/dashboard/payments/list` — never existed; the build has `/payments` and `/payments/redirect/`.
- `/dashboard/operations` — a sidebar **group**, not a page; its leaves are `/refunds` and `/disputes`.
- `/dashboard/workflow` — a sidebar **group**; its leaves are `/routing/*`.
- `/dashboard/developer-settings` — never existed; the real path is `/dashboard/developer-api-keys`.

### One old route has no equivalent destination — accepted compromise

**`/dashboard/disputes` → `/payments?status=REVERSED`**

Accepted on **2026-12-09 with sponsor approval** as a **temporary cutover compromise**.

This is **not functional parity**. The old console had a disputes section with evidence
upload; this platform has no dispute workflow at all. The redirect exists so a bookmark
does not 404 and so a merchant lands somewhere relevant (reversed payments), and the
dry-run reports it as `NOT PARITY` on every run so it can never be counted as covered.

A proper disputes module — dispute details, status timeline, evidence upload, deadline
tracking — is backlog item **B1** in `docs/BACKLOG.md`. Until it exists, do not describe
disputes as migrated.

Four rules land on a **declared "not built"** screen (Analytics, Routing rules, Settings,
Team), each with a reason in the map. The checker refuses a placeholder target unless the
rule says `expect: unavailable` and explains why.

## 2 · Deploy the redirects (cutover day, not before)

Server-side, so no front-end release is needed:

1. On the reverse proxy in front of `:8787`, add the rules from `redirects.json` as 308s
   (permanent, method-preserving).
2. Add the fallback: `/dashboard/*` → `/` with a query note so support can see where a
   link came from.
3. Verify three bookmarks by hand: a list, a detail page, and one that no longer exists.
4. Keep `:8788` running. Redirects point at the new console; the old one stays reachable
   by port for rollback.

## 3 · Retirement (only after the soak and approval)

```
bash infra/cutover/retire_old_console.sh                 # dry run — prints, changes nothing
bash infra/cutover/retire_old_console.sh --execute --confirm=RETIRE-YYYY-MM-DD
```

Pre-conditions it enforces itself:

| Check | Requirement |
|---|---|
| Soak | ≥ 10 rows with verdict `green` in `Reports/soak/soak_log.csv` |
| Parity | `check_parity.sh` exits 0 |
| Gates | `run_all.sh` exits 0 (8/8) |
| Redirect map | `check_redirects.mjs` exits 0 |
| New console live | `:8787/api/health` answers 2xx before anything is stopped |

The confirmation token is **dated**, so an old instruction cannot be replayed later. On
success it archives `services/bff/{src,package.json,tsconfig.json}`, the soak log and the
redirect map to `Reports/retire/<timestamp>/`, writes `RETIREMENT.md` naming the approval,
stops the `:8788` process, and leaves the service directory on disk.

It never deletes the service, never touches the database, and never changes payment flow.

## 4 · Rollback

| Situation | Action | Time |
|---|---|---|
| Redirect wrong, or a screen broken | Remove the proxy rule; send users to `:8788` directly | < 5 min |
| Old console already retired | `cp -R Reports/retire/<ts>/src services/bff/src` then restart it; database untouched | < 15 min |
| Soak turns not-green before retirement | Do nothing — retirement is blocked automatically | — |

Rollback works because this migration never touched state: both consoles read and write
through the same platform API, no schema change accompanies the move, and the console
writes nothing the platform did not validate.

## 5 · Rollback option status during the soak

`:8788` remains up and is checked every day by `infra/ci/soak.sh`, which fails the day if
the rollback surface stops answering. The watchdog restarts it if it dies.

## 6 · Not done, on purpose

- Redirects are **not deployed**.
- The retirement script has **not been executed**.
- `services/bff` is **unmodified and running**.
- No database, payment-flow or production configuration change is included.
