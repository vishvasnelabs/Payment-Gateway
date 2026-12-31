#!/usr/bin/env bash
# One switch for the local stack, so Docker is up only while something needs it.
#
#   ./infra/ci/stack.sh status     what is up, on which port, and what it costs
#   ./infra/ci/stack.sh ui         console only, demo data, Docker fully stopped   (default)
#   ./infra/ci/stack.sh full       complete Nelabs app (./up.sh: infra + Hyperswitch + backend + console)
#                                  plus rollback surface
#   ./infra/ci/stack.sh engine     start/repair just the Hyperswitch router trio
#   ./infra/ci/stack.sh obs        also start the engine's observability stack (heavy; opt-in)
#   ./infra/ci/stack.sh down       stop everything this script knows about, keep the data
#
# Why this exists: the engine's observability stack (grafana, loki, tempo, opensearch, prometheus,
# otel, dashboards, superposition) is ~5.5 GB of RAM on this 16 GB machine, and none of it is needed
# to use the console. The soak watchdog used to wake Postgres every 30 minutes regardless, so the
# machine never got the memory back. The mode lives in .stack-mode and the watchdog obeys it.
#
# Nothing here deletes data: containers stop, volumes stay.
set -uo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$REPO" || exit 2
MODE_FILE="$REPO/.stack-mode"
RUN="$REPO/.run"; mkdir -p "$RUN"

# shellcheck disable=SC1090
[ -f "$HOME/.hermes/scripts/.nelabs_env" ] && source "$HOME/.hermes/scripts/.nelabs_env"
[ -f "$REPO/.env" ] && set -a && source "$REPO/.env" && set +a

PLATFORM_PORT="${PLATFORM_PORT:-8091}"
CONSOLE_PORT="${CONSOLE_PORT:-8787}"
LEGACY_PORT="${LEGACY_PORT:-8788}"
DB_PORT="${PLATFORM_DB_PORT:-5544}"
ENGINE_TRIO=(hyperswitch-hyperswitch-server-1 hyperswitch-pg-1 hyperswitch-redis-standalone-1)
ENGINE_OBS=(hyperswitch-prometheus-1 hyperswitch-superposition-1 hyperswitch-tempo-1 hyperswitch-loki-1
            hyperswitch-grafana-1 hyperswitch-otel-collector-1 hyperswitch-opensearch-dashboards-1 opensearch)

say() { printf '%s\n' "$*"; }
port_up() { nc -z localhost "$1" 2>/dev/null; }
http_up() { curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$1" 2>/dev/null | grep -q '^2'; }
# `docker info` blocks while the daemon is starting or quitting, which turns a status check into a
# hang. Bound it: five seconds or the answer is "not usable right now".
docker_up() {
  docker info >/dev/null 2>&1 & local p=$!
  for _ in 1 2 3 4 5; do
    kill -0 "$p" 2>/dev/null || { wait "$p" 2>/dev/null; return $?; }
    sleep 1
  done
  kill "$p" 2>/dev/null
  return 1
}

wait_port() { for _ in $(seq 1 "$2"); do port_up "$1" && return 0; sleep 1; done; return 1; }

stop_pid() { # pidfile-shape: kill the process group we started, never a stranger on the port
  local f="$RUN/$1.pid"
  [ -f "$f" ] || return 0
  local pid; pid=$(cat "$f" 2>/dev/null)
  if [ -n "${pid:-}" ] && kill -0 "$pid" 2>/dev/null; then kill "$pid" 2>/dev/null; sleep 1; kill -9 "$pid" 2>/dev/null; fi
  rm -f "$f"
}
start_node() { # name dir env… command…
  local name="$1" dir="$2"; shift 2
  if lsof -nP -iTCP:"$(port_for "$name")" -sTCP:LISTEN >/dev/null 2>&1; then
    say "  $name already listening on :$(port_for "$name")"; return 0
  fi
  ( cd "$dir" && nohup "$@" > "/tmp/$name.log" 2>&1 & echo $! > "$RUN/$name.pid" )
}
port_for() { case "$1" in platform) echo "$PLATFORM_PORT";; console) echo "$CONSOLE_PORT";; bff) echo "$LEGACY_PORT";; esac; }

stop_nodes() { stop_pid console; stop_pid bff; stop_pid platform; }
stop_ports() { # anything still holding our ports but not started by this script
  local p
  for p in "$CONSOLE_PORT" "$LEGACY_PORT" "$PLATFORM_PORT"; do
    lsof -nP -iTCP:"$p" -sTCP:LISTEN -t 2>/dev/null | xargs -r kill 2>/dev/null
  done
}

docker_stop() { # ids…
  docker_up || return 0
  local ids=""
  for c in "$@"; do docker inspect "$c" >/dev/null 2>&1 && ids="$ids $c"; done
  [ -z "$ids" ] && return 0
  docker stop $ids >/dev/null 2>&1
}

compose_core() { docker compose --env-file "$REPO/.env" -f "$REPO/infra/docker-compose.yml" "$@"; }
compose_engine() { ( cd "$HOME/hyperswitch" && docker compose "$@" ); }

ensure_docker() {
  docker_up && return 0
  say "  starting Docker…"
  open -a Docker >/dev/null 2>&1 || true
  for _ in $(seq 1 60); do docker_up && return 0; sleep 2; done
  return 1
}

quit_docker() {
  docker_up || return 0
  say "  quitting Docker Desktop (its VM holds memory even with no containers)"
  osascript -e 'quit app "Docker"' >/dev/null 2>&1 || true
  for _ in $(seq 1 30); do docker info >/dev/null 2>&1 || break; sleep 1; done
}

mode() { cat "$MODE_FILE" 2>/dev/null || echo "ui"; }

# ── down ────────────────────────────────────────────────────────────────────
down() {
  say "stopping services"
  stop_nodes
  # The watchdog and earlier manual runs started services directly; clear the ports too.
  stop_ports
  if docker_up; then
    say "stopping containers (volumes are kept)"
    docker_stop "${ENGINE_OBS[@]}" "${ENGINE_TRIO[@]}" platform-pg platform-redis
    [ "${2:-}" = "--keep-docker" ] || quit_docker
  else
    say "docker is already stopped"
  fi
  echo "down" > "$MODE_FILE"
  say "done — nothing of ours is running"
}

# ── ui: console only, Docker untouched ──────────────────────────────────────
up_ui() {
  say "mode ui — console on demo data, Docker stopped"
  # Demo console must not carry a platform key: with one it asks a platform that is not running and
  # shows the failure; without one it says plainly that the figures are sandbox data.
  start_node console "$REPO/apps/console" env \
    PORT="$CONSOLE_PORT" PLATFORM_API_KEY= PLATFORM_API_URL= PLATFORM_TENANT="${PLATFORM_TENANT:-demo}" \
    npx tsx server/index.ts
  for _ in $(seq 1 20); do http_up "http://localhost:$CONSOLE_PORT/api/health" && break; sleep 1; done
  if http_up "http://localhost:$CONSOLE_PORT/api/health"; then
    say "  console  http://localhost:$CONSOLE_PORT  (sandbox data)"
  else
    say "  console FAILED — see /tmp/console.log"; return 1
  fi
  docker_up && quit_docker
  echo "ui" > "$MODE_FILE"
}

# ── full: complete Nelabs app + rollback surface ───────────────────────────
up_full() {
  say "mode full — complete Nelabs app (infra → Hyperswitch → backend → console) + rollback"
  ensure_docker || { say "  docker did not start; cannot run the stack"; return 1; }
  bash "$REPO/up.sh" || { say "  startup failed; fix the error above and re-run"; return 1; }

  # Rollback surface stays available until retirement is approved; it is not part of the
  # merchant product and starts after the backend is ready.
  start_node bff "$REPO/services/bff" env \
    PORT="$LEGACY_PORT" PLATFORM_API_URL="http://localhost:$PLATFORM_PORT" \
    PLATFORM_API_KEY="${PLATFORM_API_KEY:-}" SESSION_SECRET="${SESSION_SECRET:-local-dev-only}" \
    npx tsx src/index.ts
  for _ in $(seq 1 15); do http_up "http://localhost:$LEGACY_PORT/healthz" && break; sleep 1; done
  http_up "http://localhost:$LEGACY_PORT/healthz" && say "  rollback :$LEGACY_PORT" \
    || say "  rollback FAILED — see /tmp/bff.log"

  echo "full" > "$MODE_FILE"
}

# ── engine: start/repair the router trio using the same health-gated script ──
up_engine() {
  say "starting the engine (router + its postgres + redis)"
  ensure_docker || return 1
  bash "$REPO/infra/engine/up.sh" || return 1
  echo "$(mode)" > "$MODE_FILE"
}

# ── obs: the heavy half, opt-in only ────────────────────────────────────────
up_obs() {
  say "starting engine observability (about 5.5 GB — for debugging the engine, not for using it)"
  ensure_docker || return 1
  compose_engine up -d >/dev/null 2>&1
  say "  grafana :3000 · prometheus :9090 · tempo :4000 · loki :3100"
}

# ── status ─────────────────────────────────────────────────────────────────
status() {
  say "mode: $(mode)$([ "$(mode)" = down ] && echo ' (nothing should be running)')"
  say ""
  say "node services"
  local n p code
  for n in platform console bff; do
    p=$(port_for "$n")
    if port_up "$p"; then
      case "$n" in
        platform) code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://localhost:$p/health") ;;
        console)  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://localhost:$p/api/health") ;;
        bff)      code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://localhost:$p/healthz") ;;
      esac
      printf '  %-9s :%-5s up (%s)\n' "$n" "$p" "$code"
    else
      printf '  %-9s :%-5s —\n' "$n" "$p"
    fi
  done

  say ""
  say "containers"
  if docker_up; then
    local total=0
    while IFS=$'\t' read -r name mem; do
      [ -z "$name" ] && continue
      printf '  %-40s %s\n' "$name" "$mem"
    done < <(docker stats --no-stream --format '{{.Name}}\t{{.MemUsage}}' 2>/dev/null)
    total=$(docker stats --no-stream --format '{{.MemUsage}}' 2>/dev/null | awk -F'/' '
      { v=$1+0; unit=$1; sub(/^[0-9.]+/,"",unit);
        if (unit ~ /GiB/) mb+=v*1024; else if (unit ~ /MiB/) mb+=v; else if (unit ~ /KiB/) mb+=v/1024; else mb+=v/1048576 }
      END { printf "%.2f", mb/1024 }')
    say "  ~${total:-0} GB of container memory in use"
  else
    say "  docker is not running"
  fi
}

case "${1:-status}" in
  ui)      up_ui ;;
  full)    up_full ;;
  engine)  up_engine ;;
  obs)     up_obs ;;
  down)    down ;;
  status)  status ;;
  *)       say "usage: $0 {status|ui|full|engine|obs|down}"; exit 2 ;;
esac
