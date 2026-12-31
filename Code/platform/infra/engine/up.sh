#!/usr/bin/env bash
# Hyperswitch bring-up — dependencies first, then the pinned router, then readiness.
#
# Only the services the engine actually needs are started: PostgreSQL, Redis, the migration and
# config seed steps the compose file depends on, and the router. The control centre, web UI and
# observability profiles are deliberately not started here. Safe to re-run: already-running
# healthy containers are reused, and a container that exited is reported instead of duplicated.
set -uo pipefail
ENGINE_DIR="${ENGINE_DIR:-$HOME/hyperswitch}"
HEALTH_URL="${HEALTH_URL:-http://localhost:8080/health}"
WAIT_SECONDS="${WAIT_SECONDS:-180}"
DEPS_WAIT_SECONDS="${DEPS_WAIT_SECONDS:-90}"

# Pin the router image to the build compatible with the engine database schema.
# The upstream compose uses a floating `:standalone` tag, which can move ahead of
# the pinned migrations on a restart (`pull_policy: always`). Include the engine's
# local override as well, since it carries operational seeds/ports.
ENGINE_PIN_FILE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/docker-compose.pin.yml"
if [ -f "$ENGINE_PIN_FILE" ]; then
  if [ -f "$ENGINE_DIR/docker-compose.override.yml" ]; then
    export COMPOSE_FILE="$ENGINE_DIR/docker-compose.yml:$ENGINE_DIR/docker-compose.override.yml:$ENGINE_PIN_FILE"
  else
    export COMPOSE_FILE="$ENGINE_DIR/docker-compose.yml:$ENGINE_PIN_FILE"
  fi
fi

say() { printf '  %-8s %s\n' "$1" "$2"; }
die() { printf '  %-8s %s\n' "FAIL" "$2"; exit 1; }

[ -d "$ENGINE_DIR" ] || die "" "engine directory not found: $ENGINE_DIR"
command -v docker >/dev/null 2>&1 || die "" "docker is not on PATH"
docker info >/dev/null 2>&1 || die "" "docker daemon is not running — start Docker Desktop and re-run"

# diesel rewrites schema.rs while applying its patch; that file is generated, not a decision.
# It is restored at the end if it changed, so the tree keeps the pinned schema.
schema="crates/diesel_models/src/schema.rs"

container_id_for() {
  (cd "$ENGINE_DIR" && docker compose ps -q "$1" 2>/dev/null | head -1)
}

container_health() {
  local svc="$1" cid state health
  cid=$(container_id_for "$svc")
  [ -n "$cid" ] || { echo missing; return; }
  state=$(docker inspect -f '{{.State.Status}}' "$cid" 2>/dev/null || echo unknown)
  [ "$state" = "running" ] || { echo "$state"; return; }
  health=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}running{{end}}' "$cid" 2>/dev/null || echo unknown)
  echo "$health"
}

wait_healthy() {
  local svc="$1"
  local timeout="$2"
  local label="$3"
  local deadline=$((SECONDS + timeout))
  local status
  while [ "$SECONDS" -lt "$deadline" ]; do
    status=$(container_health "$svc")
    [ "$status" = "healthy" ] && return 0
    case "$status" in
      exited|dead|missing|unknown)
        die "" "$label container is $status — see: (cd $ENGINE_DIR && docker compose ps)";;
    esac
    sleep 1
  done
  die "" "$label did not become healthy in ${timeout}s (last: $status) — see: (cd $ENGINE_DIR && docker compose logs $svc)"
}

# A stray process on the router port would make compose fail later with a bind error. Say what it is.
if nc -z localhost 8080 2>/dev/null; then
  router_cid=$(container_id_for hyperswitch-server)
  if [ -z "$router_cid" ] || [ "$(docker inspect -f '{{.State.Running}}' "$router_cid" 2>/dev/null)" != "true" ]; then
    die "" "port 8080 is already in use by another process; stop it or free the port and re-run"
  fi
fi

say "1/5" "starting Hyperswitch dependencies (PostgreSQL, Redis)"
if ! (cd "$ENGINE_DIR" && docker compose up -d pg redis-standalone >/tmp/engine_deps_up.log 2>&1); then
  tail -8 /tmp/engine_deps_up.log
  die "" "could not start Hyperswitch dependencies — see /tmp/engine_deps_up.log"
fi
wait_healthy pg "$DEPS_WAIT_SECONDS" "Hyperswitch PostgreSQL"
wait_healthy redis-standalone "$DEPS_WAIT_SECONDS" "Hyperswitch Redis"
say "" "postgres healthy · redis healthy"

say "2/5" "seeding payment_callback (idempotent)"
pg_cid=$(container_id_for pg)
[ -n "$pg_cid" ] || die "" "Hyperswitch PostgreSQL container not found"
tables=$(docker exec "$pg_cid" psql -U db_user -d hyperswitch_db -tAc \
  "SELECT to_regclass('public.configs');" 2>/dev/null | tr -d '[:space:]')
if [ -z "$tables" ] || [ "$tables" = "NULL" ]; then
  # A fresh volume has no tables yet. The compose seed step runs after migrations; if this
  # checkout has no seed step the router will report a missing payment_callback row instead.
  say "" "configs table not migrated yet — seed will run with the router"
else
  present=$(docker exec "$pg_cid" psql -U db_user -d hyperswitch_db -tAc \
    "SELECT count(*) FROM configs WHERE key='payment_callback';" 2>&1 | tr -d '[:space:]')
  if [ "$present" = "0" ]; then
    docker exec "$pg_cid" psql -U db_user -d hyperswitch_db -q \
      -c "INSERT INTO configs(key, config) VALUES ('payment_callback', '{\"mode\":\"legacy\"}');" >/dev/null 2>&1 \
      || die "" "seed insert failed"
    say "" "row inserted"
  elif [ "$present" = "1" ]; then
    say "" "row already present"
  else
    say "" "could not read configs table — leaving it to the compose seed step"
  fi
fi

say "3/5" "clearing cached payment_callback config"
redis_cid=$(container_id_for redis-standalone)
if [ -n "$redis_cid" ]; then
  keys=$(docker exec "$redis_cid" redis-cli --scan --pattern '*payment_callback*' 2>/dev/null | tr -d '\r' || true)
  if [ -n "$keys" ]; then
    while IFS= read -r key; do
      [ -n "$key" ] && docker exec "$redis_cid" redis-cli DEL "$key" >/dev/null 2>&1 || true
    done <<< "$keys"
    say "" "cache cleared"
  else
    say "" "cache cold"
  fi
fi

say "4/5" "starting Hyperswitch router"
# The local DB volume already carries the full diesel schema. Running the migration helper
# container every cold start re-downloads diesel_cli from GitHub (minutes on a slow link).
# Skip that helper only when __diesel_schema_migrations has rows; a fresh volume still runs
# the normal compose dependency chain. payment_callback seed/cache reset are done above.
migrated=$(docker exec "$pg_cid" psql -U db_user -d hyperswitch_db -tAc \
  "SELECT count(*) FROM __diesel_schema_migrations;" 2>/dev/null | tr -d '[:space:]')
if [ "${migrated:-0}" -gt 0 ] 2>/dev/null; then
  say "" "existing schema detected ($migrated migrations) — skipping migration helper download"
  # The router also needs Superposition. Its seed lives in the Redis volume, so skip the
  # slow one-shot seed container when the persisted config is already present.
  seeded=$(docker exec "$redis_cid" redis-cli --scan --pattern 'localorg_dev::*' 2>/dev/null | head -1 || true)
  if [ -n "$seeded" ]; then
    say "" "existing routing config in Redis — skipping Superposition seed"
    if ! (cd "$ENGINE_DIR" && docker compose up -d --no-deps superposition >/tmp/engine_up.log 2>&1); then
      tail -8 /tmp/engine_up.log
      die "" "could not start Hyperswitch routing dependencies — see /tmp/engine_up.log"
    fi
    sleep 1
  else
    if ! (cd "$ENGINE_DIR" && docker compose up -d --no-deps superposition superposition-init >/tmp/engine_up.log 2>&1); then
      tail -8 /tmp/engine_up.log
      die "" "could not start Hyperswitch routing dependencies — see /tmp/engine_up.log"
    fi
    init_cid=$(container_id_for superposition-init)
    if [ -n "$init_cid" ]; then
      for _ in $(seq 1 30); do
        init_state=$(docker inspect -f '{{.State.Status}}' "$init_cid" 2>/dev/null || echo missing)
        if [ "$init_state" = "exited" ]; then
          init_code=$(docker inspect -f '{{.State.ExitCode}}' "$init_cid" 2>/dev/null || echo 1)
          [ "$init_code" = "0" ] && break
        fi
        sleep 1
      done
    fi
  fi
  if ! (cd "$ENGINE_DIR" && docker compose up -d --no-deps hyperswitch-server >>/tmp/engine_up.log 2>&1); then
    tail -8 /tmp/engine_up.log
    die "" "could not start Hyperswitch router — see /tmp/engine_up.log"
  fi
else
  if ! (cd "$ENGINE_DIR" && docker compose up -d hyperswitch-server >/tmp/engine_up.log 2>&1); then
    tail -8 /tmp/engine_up.log
    die "" "could not start Hyperswitch router — see /tmp/engine_up.log"
  fi
fi

say "5/5" "waiting for router health check"
deadline=$((SECONDS + WAIT_SECONDS))
code="000"
status="starting"
while [ "$SECONDS" -lt "$deadline" ]; do
  status=$(container_health hyperswitch-server)
  case "$status" in
    exited|dead|missing)
      die "" "Hyperswitch router container is $status — see: docker logs hyperswitch-hyperswitch-server-1";;
  esac
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$HEALTH_URL" 2>/dev/null || echo 000)
  [ "$code" = "200" ] && [ "$status" = "healthy" ] && break
  sleep 2
done
[ "$code" = "200" ] && [ "$status" = "healthy" ] || \
  die "" "Hyperswitch router did not become healthy in ${WAIT_SECONDS}s (health $code, container $status) — see: docker logs hyperswitch-hyperswitch-server-1"
say "" "engine healthy — $HEALTH_URL returns 200"

if git -C "$ENGINE_DIR" status --porcelain | grep -q "$schema"; then
  git -C "$ENGINE_DIR" checkout -- "$schema" 2>/dev/null \
    && say "" "schema.rs restored to the pin (the migration runner rewrites it on start)"
fi
diff=$(git -C "$ENGINE_DIR" status --porcelain | sed 's/^ *//; s/ *$//')
if [ -z "$diff" ] || [ "$diff" = "M crates/diesel_models/drop_id.patch" ]; then
  say "" "pin check — $(git -C "$ENGINE_DIR" describe --tags --always), approved hunk only"
else
  printf '  %-8s %s\n' "WARN" "engine differs beyond the approved hunk:"
  printf '%s\n' "$diff" | sed 's/^/           /'
fi
