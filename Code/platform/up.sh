#!/usr/bin/env bash
# One command to start Nelabs completely, in dependency order:
#   platform PostgreSQL/Redis -> Hyperswitch PostgreSQL/Redis -> Hyperswitch router (healthy)
#   -> Nelabs backend (healthy and engine-ready) -> Nelabs console (healthy).
#
#   ./up.sh              complete Nelabs app
#   ./up.sh --obs        plus platform observability (heavy, optional)
#   ./up.sh --infra      platform data plane only (postgres, redis)
#   ./up.sh --engine     accepted for compatibility; the complete app always includes Hyperswitch
#   ./up.sh --all        alias for --obs with the complete app
#
# Idempotent and duplicate-safe: already-running healthy services are reused; a port held by an
# unrelated process is reported instead of starting a second copy. Readiness is polled from health
# checks, never a fixed sleep. No credentials are printed.
set -uo pipefail
cd "$(dirname "$0")"
REPO="$PWD"
RUN="$REPO/.run"
mkdir -p "$RUN"

say() { printf '  %-9s %s\n' "$1" "$2"; }
die() { printf '  %-9s %s\n' "FAIL" "$2"; exit 1; }

WITH_OBS=0
INFRA_ONLY=0
for a in "$@"; do
  case "$a" in
    --obs|--all) WITH_OBS=1;;
    --engine)    : ;;
    --infra)     INFRA_ONLY=1;;
    -h|--help)
      sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'
      exit 0;;
    *) die "" "unknown flag $a";;
  esac
done

# Local port overrides (when present) and repo secrets are read into the process environment.
# Nothing here is echoed. A missing .nelabs_env is fine: defaults below work without it.
if [ -f "$HOME/.hermes/scripts/.nelabs_env" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$HOME/.hermes/scripts/.nelabs_env"
  set +a
fi

if [ ! -f .env ]; then
  say "env" "no .env — generating one with random local passwords"
  printf 'PLATFORM_DB_NAME=platform\nPLATFORM_DB_USER=platform\nPLATFORM_DB_PASS=%s\nPLATFORM_DB_PORT=5544\nPLATFORM_REDIS_PORT=6479\nGRAFANA_PASS=%s\nENGINE_BASE_URL=http://localhost:8080\n' \
    "$(openssl rand -hex 16)" "$(openssl rand -hex 12)" > .env
  chmod 600 .env
fi

set -a
# shellcheck disable=SC1091
source .env
set +a

PLATFORM_PORT="${PLATFORM_PORT:-8091}"
CONSOLE_PORT="${CONSOLE_PORT:-8787}"
STOREFRONT_PORT="${STOREFRONT_PORT:-4310}"
DB_PORT="${PLATFORM_DB_PORT:-5544}"
REDIS_PORT="${PLATFORM_REDIS_PORT:-6479}"
ENGINE_HEALTH_URL="${ENGINE_HEALTH_URL:-http://localhost:8080/health}"
PLATFORM_WAIT_SECONDS="${PLATFORM_WAIT_SECONDS:-60}"
CONSOLE_WAIT_SECONDS="${CONSOLE_WAIT_SECONDS:-45}"
INFRA_WAIT_SECONDS="${INFRA_WAIT_SECONDS:-60}"

container_status() {
  local name="$1" state health
  state=$(docker inspect -f '{{.State.Status}}' "$name" 2>/dev/null || echo missing)
  if [ "$state" = "running" ]; then
    health=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}running{{end}}' "$name" 2>/dev/null || echo unknown)
    echo "$health"
  else
    echo "$state"
  fi
}

# `docker info` blocks while the daemon is starting or quitting; bound it so a status check
# never becomes a hang.
docker_up() {
  docker info >/dev/null 2>&1 &
  local p=$! i=0
  while kill -0 "$p" 2>/dev/null && [ "$i" -lt 5 ]; do sleep 1; i=$((i + 1)); done
  if kill -0 "$p" 2>/dev/null; then kill "$p" 2>/dev/null; return 1; fi
  wait "$p" 2>/dev/null
}

ensure_docker() {
  docker_up && return 0
  if [ "$(uname -s)" = "Darwin" ] && [ -d /Applications/Docker.app ]; then
    say "docker" "Docker Desktop is not running — starting it"
    open -a Docker >/dev/null 2>&1 || true
    local deadline=$((SECONDS + ${DOCKER_WAIT_SECONDS:-180}))
    while [ "$SECONDS" -lt "$deadline" ]; do
      docker_up && return 0
      sleep 2
    done
  fi
  die "" "Docker is not running — start Docker Desktop and re-run ./up.sh"
}

port_up() { nc -z localhost "$1" 2>/dev/null; }
http_ok() {
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$1" 2>/dev/null || echo 000)
  case "$code" in 2??) return 0;; *) return 1;; esac
}

wait_healthy() {
  local name="$1"
  local timeout="$2"
  local label="$3"
  local deadline=$((SECONDS + timeout))
  local status
  while [ "$SECONDS" -lt "$deadline" ]; do
    status=$(container_status "$name")
    [ "$status" = "healthy" ] && return 0
    [ "$status" = "exited" ] || [ "$status" = "dead" ] && \
      die "" "$label container $name is $status — see: docker logs $name"
    sleep 1
  done
  die "" "$label did not become healthy in ${timeout}s (last: $status) — see: docker logs $name"
}

check_listener_or_reuse() {
  local port="$1" label="$2" url="$3"
  port_up "$port" || return 1
  if http_ok "$url"; then
    say "$label" "already running on :$port (healthy)"
    return 0
  fi
  die "" "port $port is already in use by another process — stop it or free the port, then re-run ./up.sh"
}

compose_core() {
  docker compose --env-file "$REPO/.env" -f "$REPO/infra/docker-compose.yml" "$@"
}

# ── 1 · infrastructure: platform PostgreSQL and Redis ───────────────────────
ensure_docker

if [ ! -f infra/certs/ca.crt ]; then
  say "certs" "issuing service certificates"
  bash infra/certs/gen_certs.sh >/dev/null || die "" "certificate generation failed"
fi

for pair in "$DB_PORT:platform-pg:PostgreSQL" "$REDIS_PORT:platform-redis:Redis"; do
  port="${pair%%:*}"; rest="${pair#*:}"; name="${rest%%:*}"; label="${rest#*:}"
  status_name=$(container_status "$name")
  if port_up "$port"; then
    case "$status_name" in
      exited|dead|missing|unknown)
        die "" "port $port is already in use by another process (expected container $name is not running) — free the port and re-run";;
    esac
  fi
done

say "infra" "starting platform PostgreSQL and Redis"
if [ "$WITH_OBS" = 1 ]; then
  if ! compose_core --profile obs up -d postgres redis otel prometheus grafana >/tmp/up.log 2>&1; then
    tail -8 /tmp/up.log
    die "" "platform infrastructure failed to start — see /tmp/up.log"
  fi
else
  if ! compose_core up -d postgres redis >/tmp/up.log 2>&1; then
    tail -8 /tmp/up.log
    die "" "platform infrastructure failed to start — see /tmp/up.log"
  fi
fi
wait_healthy platform-pg "$INFRA_WAIT_SECONDS" "platform PostgreSQL"
wait_healthy platform-redis "$INFRA_WAIT_SECONDS" "platform Redis"
say "" "postgres healthy · redis healthy"

if [ "$INFRA_ONLY" = 1 ]; then
  say "done" "platform data plane is up"
  exit 0
fi

# ── 2 · Hyperswitch: dependencies, router, health check ─────────────────────
if [ "$(container_status hyperswitch-hyperswitch-server-1)" = "healthy" ] && http_ok "$ENGINE_HEALTH_URL"; then
  say "engine" "already running on :8080 (healthy)"
else
  say "engine" "starting Hyperswitch (PostgreSQL + Redis, then router readiness)"
  bash "$REPO/infra/engine/up.sh" || die "" "Hyperswitch engine did not become ready. The backend and console were not started; fix the engine error above and re-run ./up.sh."
  http_ok "$ENGINE_HEALTH_URL" || die "" "Hyperswitch did not answer its health check at $ENGINE_HEALTH_URL"
fi

# ── 3 · Nelabs backend, only after the engine is ready ──────────────────────
if ! check_listener_or_reuse "$PLATFORM_PORT" "backend" "http://localhost:$PLATFORM_PORT/health"; then
  say "backend" "starting on :$PLATFORM_PORT"
  rm -f "$RUN/platform.pid"
  (
    cd "$REPO/services/payments" || exit 1
    nohup env PORT="$PLATFORM_PORT" STORE=postgres npx tsx src/server.ts \
      > /tmp/platform.log 2>&1 &
    echo $! > "$RUN/platform.pid"
  )
  deadline=$((SECONDS + PLATFORM_WAIT_SECONDS))
  healthy=0
  while [ "$SECONDS" -lt "$deadline" ]; do
    if http_ok "http://localhost:$PLATFORM_PORT/health" && http_ok "http://localhost:$PLATFORM_PORT/ready"; then
      healthy=1
      break
    fi
    sleep 1
  done
  if [ "$healthy" != 1 ]; then
    tail -8 /tmp/platform.log 2>/dev/null | sed 's/^/           /' || true
    if http_ok "http://localhost:$PLATFORM_PORT/health"; then
      die "" "backend started but is not ready (the engine check failed) — see /tmp/platform.log"
    fi
    die "" "backend did not become healthy in ${PLATFORM_WAIT_SECONDS}s — see /tmp/platform.log"
  fi
  say "" "backend healthy on :$PLATFORM_PORT · engine reachable"
fi
# This check runs for a reused backend too: liveness alone must not let the console start when
# the backend cannot reach Hyperswitch.
if ! http_ok "http://localhost:$PLATFORM_PORT/ready"; then
  die "" "backend is running on :$PLATFORM_PORT but is not ready (the engine check failed) — see /tmp/platform.log"
fi

# ── 4 · Nelabs console, only after the backend is ready ─────────────────────
if ! check_listener_or_reuse "$CONSOLE_PORT" "console" "http://localhost:$CONSOLE_PORT/api/health"; then
  say "console" "starting on :$CONSOLE_PORT"
  rm -f "$RUN/console.pid"
  (
    cd "$REPO/apps/console" || exit 1
    nohup env PORT="$CONSOLE_PORT" PLATFORM_API_URL="http://localhost:$PLATFORM_PORT" \
      PLATFORM_API_KEY="${PLATFORM_API_KEY:-}" PLATFORM_TENANT="${PLATFORM_TENANT:-}" \
      npx tsx server/index.ts > /tmp/console.log 2>&1 &
    echo $! > "$RUN/console.pid"
  )
  deadline=$((SECONDS + CONSOLE_WAIT_SECONDS))
  healthy=0
  while [ "$SECONDS" -lt "$deadline" ]; do
    if http_ok "http://localhost:$CONSOLE_PORT/api/health"; then healthy=1; break; fi
    sleep 1
  done
  if [ "$healthy" != 1 ]; then
    tail -8 /tmp/console.log 2>/dev/null | sed 's/^/           /' || true
    die "" "console did not become healthy in ${CONSOLE_WAIT_SECONDS}s — see /tmp/console.log"
  fi
  say "" "console healthy on :$CONSOLE_PORT"
fi

# ── 5 · Ecommerce integration demo storefront (if present) ───────────────────
STOREFRONT_DIR="$REPO/Tests/Ecommerce_Integration_Demo_2026-12-22/app"
if [ -d "$STOREFRONT_DIR" ]; then
  if ! check_listener_or_reuse "$STOREFRONT_PORT" "storefront" "http://localhost:$STOREFRONT_PORT/api/health"; then
    say "storefront" "starting Kapi & Co. storefront on :$STOREFRONT_PORT"
    rm -f "$RUN/storefront.pid"
    (
      cd "$STOREFRONT_DIR" || exit 1
      nohup env PORT="$STOREFRONT_PORT" NELABS_CONSOLE_URL="http://localhost:$CONSOLE_PORT" \
        node server.mjs > /tmp/kapi_store.log 2>&1 &
      echo $! > "$RUN/storefront.pid"
    )
    deadline=$((SECONDS + 20))
    healthy=0
    while [ "$SECONDS" -lt "$deadline" ]; do
      if http_ok "http://localhost:$STOREFRONT_PORT/api/health"; then healthy=1; break; fi
      sleep 1
    done
    if [ "$healthy" != 1 ]; then
      tail -8 /tmp/kapi_store.log 2>/dev/null | sed 's/^/           /' || true
      die "" "storefront did not become healthy in 20s — see /tmp/kapi_store.log"
    fi
    connected=0
    deadline=$((SECONDS + 15))
    while [ "$SECONDS" -lt "$deadline" ]; do
      if curl -s --max-time 4 "http://localhost:$STOREFRONT_PORT/api/integration/status" | grep -q '"connected":true'; then
        connected=1
        break
      fi
      sleep 1
    done
    if [ "$connected" = 1 ]; then
      say "" "storefront healthy on :$STOREFRONT_PORT · Nelabs checkout connected"
    else
      say "storefront" "running on :$STOREFRONT_PORT but Nelabs checkout connection is not ready yet (page retries automatically)"
    fi
  fi
fi

echo
echo "full" > "$REPO/.stack-mode" 2>/dev/null || true
say "ready" "Nelabs is up"
printf '            console   http://localhost:%s\n' "$CONSOLE_PORT"
printf '            backend   http://localhost:%s/health  (readiness: /ready)\n' "$PLATFORM_PORT"
printf '            engine    %s\n' "$ENGINE_HEALTH_URL"
if [ -d "$STOREFRONT_DIR" ]; then
  printf '            storefront http://localhost:%s\n' "$STOREFRONT_PORT"
fi
say "" "stop with ./down.sh · check with ./verify.sh"
