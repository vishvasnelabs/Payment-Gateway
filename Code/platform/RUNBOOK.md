# Runbook

Phase 4 deliverable. One file for setup, gates, certificates, recovery and the
second-person test. If this file is wrong, M4 is not met.

## 1 · What this repository is

Infrastructure for the Nelabs payments platform. At M4 it contains **no product
code** — no payment endpoint, no domain model. Product code starts in P5 against
the frozen contract in `contracts/openapi.yaml`.

Two stacks run side by side and never share a network:

| Stack | Compose project | Network | Ports |
|---|---|---|---|
| Platform (postgres, redis) | `platform-core` | `platform_net` | 5544, 6479 |
| Observability (otel, prom, grafana) | `platform-core`, profile `obs` | `platform_net` | 4317/4318, 9095, 3010 |
| Payment engine (Hyperswitch) | `hyperswitch` | its own | 8080 |

The local platform reaches the engine at `http://localhost:8080` (production uses
mTLS on port 8080). There is no shared network, no shared database and no shared
credential.

## 2 · Prerequisites

- Docker Desktop running (the daemon, not just the app icon)
- Node 20+ for the contract gate (`npx @redocly/cli`)
- `openssl` for certificates
- About 3 GB free. The engine stack is the heavy one; run `./up.sh` without
  `--engine` when you do not need it.

## 3 · One command

```bash
./up.sh            # complete Nelabs app: platform data plane -> Hyperswitch -> backend -> console
./up.sh --obs      # complete app plus platform observability
./up.sh --infra    # only the platform data plane (PostgreSQL and Redis)
./up.sh --all      # alias for --obs (kept for older notes)
./verify.sh        # health, readiness, endpoints, network isolation
./down.sh          # stop nodes, platform containers and Hyperswitch; add --volumes for platform data
```

`up.sh` generates `.env` with random local passwords on first run and issues
certificates if they are missing. It starts PostgreSQL/Redis first, then the pinned
Hyperswitch dependencies and router, waits for the engine health check, starts the
Nelabs backend and waits for `/health` and `/ready`, and only then starts the console.
Running it twice reuses healthy services and refuses to duplicate a port already in use.

To make provider connections and engine-backed payments work, set in `.env`:
`ENGINE_ADMIN_KEY` (engine admin key used only for `/accounts` and `/api_keys`) and
`ENGINE_API_KEY` (merchant API key for the workspace, sent as `api-key`). Never log or
commit either value.

| Stage | Failure message |
|---|---|
| Docker daemon | starts Docker Desktop on macOS and waits; otherwise names the problem |
| Platform infrastructure | prints the failing log tail and says which container is unhealthy |
| Hyperswitch | dependencies must be healthy, router must return 200 and be healthy; backend/console are not started on failure |
| Backend | names `/tmp/platform.log`, and distinguishes liveness from engine readiness (`/ready`) |
| Console | waits for `/api/health` and points at `/tmp/console.log` |

## 4 · Gates

```bash
bash infra/ci/run_all.sh      # 0 green · 1 failed · 3 blocked
bash infra/ci/prove_gates.sh  # every gate must block its fixture
```

| Gate | Blocks |
|---|---|
| compose | a service that references something absent |
| secrets | keys, PEM headers, provider tokens, tracked `.env` |
| contract | a spec that no longer lints, or a new undeclared path parameter |
| hygiene | broken relative links, binaries over 1 MB, conflict markers |
| env | a compose variable nobody declared, a literal password |
| tests | a failing suite; **blocked** while no product code exists |
| fund-neutrality | settlement, payout, escrow, wallet-balance, IFSC vocabulary in source |

`tests` and `fund-neutrality` report **BLOCKED**, not pass, until P5. That is
deliberate: an empty tree must not read as green. Both turn green with the first
real test and the first real module, and the neutrality gate then fails the build
if settlement vocabulary ever appears.

## 5 · Certificates

```bash
bash infra/certs/gen_certs.sh     # CA, engine server cert, platform client cert
bash infra/certs/test_mtls.sh     # proves both directions
```

Keys are mode 600 under `infra/certs/`, gitignored, never in an image. Rotation:
delete `infra/certs/`, re-run `gen_certs.sh`, re-run `test_mtls.sh`, restart the
dependent service. The test asserts three things: both certs chain to the CA, a
client with a certificate is accepted and its CN is seen by the server, and a
client without one is refused.

## 6 · Backup and restore

```bash
bash infra/backup_restore.sh
```

Dumps the platform database, restores into `platform_restore`, and compares
`count:md5` of the restored rows against the source. A mismatch fails the drill.
Each pass appends a line to `infra/backups/RESTORE_LOG.txt`. RPO 15 min and
RTO 1 h remain **targets** until P11 runs this on the production-sized database.

## 7 · Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Cannot connect to the Docker daemon` | Docker Desktop not started | `open -a Docker`, wait for the whale to stop animating |
| Engine returns 500 on every payment, logs are silent | `payment_callback` row missing, and the miss is cached | `bash infra/engine/up.sh` — it seeds and invalidates |
| Port already in use | engine pg on 5434, platform pg on 5544 | change `PLATFORM_DB_PORT` in `.env` |
| Gates pass instantly | you are not in the repo root; scripts `cd` to their own root | run from `Code/platform` |
| `compose config` fails on `${VAR}` | missing `.env` | copy `.env.example`, or run `./up.sh` |

## 8 · Second-person test (M4)

The gate asks a second engineer to reach a running stack using this file alone.

1. Fresh clone, nothing configured, Docker Desktop running.
2. Run `./up.sh --all`. Expect: env generated, certificates issued, postgres and
   redis healthy, engine health 200, total under four minutes warm.
3. Run `./verify.sh`. Expect five containers, three endpoints at 200, and no
   engine container on `platform_net`.
4. Run `bash infra/ci/run_all.sh`. Expect 5 passed, 0 failed, 2 blocked.
5. Run `bash infra/backup_restore.sh`. Expect identical digests.

Record the name and date of the person who did this. A run by the author of the
runbook is not a second-person test, whatever it proves.

### 8.1 Verification record

| Run | Who | Date | Result |
|---|---|---|---|
| 1 | agent (author) | 8 Dec 2026 | Passed — see below. **Does not satisfy the gate** |

Executed in a throwaway clone of the repository, with the working stack stopped
so ports were free. Clone contained 31 files and 6 commits, nothing configured.

| Step | Expected | Actual |
|---|---|---|
| `./up.sh --all` | env generated, certs issued, stack healthy | Passed in **47 s** warm |
| engine health | 200 | 200; `payment_callback` seeded, cache cleared |
| engine pin check | approved hunk only | `2026.11.11.1-hotfix12`, `schema.rs` restored to pin |
| `./verify.sh` | 5 containers, 3 endpoints 200, no engine on `platform_net` | Exactly that |
| `run_all.sh` | 5 passed / 2 blocked | **6 passed, 0 failed, 2 blocked** (engine-pin gate added) |
| `prove_gates.sh` | every gate blocks | **8 of 8** |
| `backup_restore.sh` | identical digests | 500 rows, `7fd7878…` on both sides |

What this proves: the runbook is sufficient for someone who already knows the
system. What it does not prove: that it is sufficient for someone who doesn't.
That is the whole point of the gate, and it stays open until a second person
runs it and signs the row.

### 8.2 M4 decision

| Approver | Date | Decision | Basis |
|---|---|---|---|
| Sponsor | 8 Dec 2026 | **Approved** | Instruction to close M4; §8.1 is the evidence |
| Second engineer | — | *pending* | Runs steps 1–5 and signs; the only item M4 leaves open |

M4 is closed as a recorded decision. The second-person row is deliberately blank:
it is the one check that cannot be satisfied by the person who wrote the runbook,
and closing the gate does not make that test unnecessary — it moves it to the
first day a second engineer joins.

## 9 · Repository protection

Direct pushes to `main` are rejected by a local hook:

```bash
git config core.hooksPath .githooks   # once per clone
```

The hook lives in `.githooks/pre-push` so it travels with the repository rather
than sitting in someone's global config. Server-side branch protection is
configured where the remote lives; until a remote exists, the hook is the
enforcement, not a substitute for it.


## 10 · Database

The platform owns its own Postgres (`platform-pg`, port 5544); the engine has a
separate one on 5434 and the two are never joined.

```bash
docker exec platform-pg psql -U platform -d postgres -c "CREATE DATABASE platform_test"   # once
cd services/payments && npx vitest run          # 10 integration tests run against it
```

Migrations live in `services/payments/migrations/` and are applied by `migrate()`
at boot, in filename order, each inside a transaction and recorded in
`schema_migrations`. Every merchant table carries `merchant_id NOT NULL`; the
repository refuses a query without tenant context before it reaches the network.

## 11 · Engine upgrade procedure

An engine upgrade is the riskiest routine change in the system: it can break the
pinned patch, the migrations, or the config the router refuses to boot without.

**Before touching the pin:**

```bash
bash infra/engine/upgrade_rehearsal.sh     # must pass on the CURRENT pin first
```

That is the baseline. A rehearsal that fails before the upgrade tells you the
environment is already wrong, and an upgrade would hide it.

**The upgrade, in order:**

1. Record the current commit and tag in `docs/MILESTONES.md`.
2. `git -C ~/hyperswitch fetch && git -C ~/hyperswitch checkout <new-tag>`
3. Re-apply the one approved patch hunk if `drop_id.patch` no longer applies
   (`docs/ENGINE_PIN_EXCEPTION_01.md`) — or drop the exception if upstream fixed
   the printer format. Decide which, and write it down.
4. `bash infra/engine/up.sh`
5. `bash infra/engine/upgrade_rehearsal.sh` — all six checks must pass.
6. Run one sandbox payment and one refund through `POST /v1/payments` and
   `POST /v1/refunds`, then verify both by status read.

**Rollback:** `git -C ~/hyperswitch checkout 2026.11.11.1-hotfix12`, then
`bash infra/engine/up.sh`. The database migrations are forward-only: if the new
version applied migrations the old one cannot read, restore the engine database
from the most recent dump before rolling back — the platform's own database is
unaffected either way.

**Staging rehearsal.** The migration and patch path is rehearsed on staging
infrastructure, not just on the dev stack:

```bash
bash infra/engine/staging_rehearsal.sh
```

It starts a separate compose project (`hs_staging`) with its own volumes and no
published ports, runs the migrations from the pinned tree onto an empty database,
records how many applied, checks the approved hunk is what allowed it, then tears
the stack down. Last run: 565 migrations, 51 tables, five checks passed.

**Never** upgrade by pulling `latest` in place. The pin is the thing that makes
the exception list finite.
