# Nelabs payments platform — infrastructure

Phase 4 (M4) infrastructure for the India-first payment orchestration platform.
No product code lives here yet; product code starts in P5 against the contract
frozen at M2.

**Start here: [RUNBOOK.md](RUNBOOK.md).**

```bash
./up.sh            # one command: platform data plane -> Hyperswitch -> backend -> console
./verify.sh        # container health, readiness endpoints, network isolation
./down.sh          # stop nodes, platform containers and Hyperswitch; volumes kept
bash infra/ci/run_all.sh
```

`./up.sh --infra` starts only the platform PostgreSQL and Redis. `./up.sh --obs` also starts the
platform observability profile. `--all` is kept as an alias for `--obs`.

For provider connections and engine-backed payments, `.env` must hold both engine credentials:
`ENGINE_ADMIN_KEY` (provisions merchants/connector accounts) and `ENGINE_API_KEY` (the merchant API
key for the workspace). Never commit them; `./down.sh` and `./up.sh` never print them.
