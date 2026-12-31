#!/usr/bin/env bash
# Stops what ./up.sh started: Nelabs node services, platform containers and the Hyperswitch
# router/dependencies. Data volumes are kept unless --volumes is passed (platform compose only).
set -uo pipefail
cd "$(dirname "$0")"
REPO="$PWD"
RUN="$REPO/.run"

if [ -f "$HOME/.hermes/scripts/.nelabs_env" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$HOME/.hermes/scripts/.nelabs_env"
  set +a
fi
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

PLATFORM_PORT="${PLATFORM_PORT:-8091}"
CONSOLE_PORT="${CONSOLE_PORT:-8787}"
LEGACY_PORT="${LEGACY_PORT:-8788}"
STOREFRONT_PORT="${STOREFRONT_PORT:-4310}"

stop_pidfile() {
  local f="$RUN/$1.pid" pid
  [ -f "$f" ] || return 0
  pid=$(cat "$f" 2>/dev/null || true)
  if [ -n "${pid:-}" ] && kill -0 "$pid" 2>/dev/null; then
    kill "$pid" 2>/dev/null || true
    for _ in 1 2 3 4 5; do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
    kill -9 "$pid" 2>/dev/null || true
  fi
  rm -f "$f"
}

# The watchdog and earlier manual runs may have started services outside pidfiles. Clear our
# listener ports only when the process still looks like one of the Nelabs Node services.
stop_listener() {
  local port="$1" pid cmd
  for pid in $(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null || true); do
    cmd=$(ps -p "$pid" -o command= 2>/dev/null || true)
    case "$cmd" in
      *"server/index.ts"*|*"services/payments"*|*"src/server.ts"*|*"services/bff"*|*"tsx"*node*|*node*tsx*|*"server.mjs"*)
        kill "$pid" 2>/dev/null || true;;
    esac
  done
}

say() { printf '  %-9s %s\n' "$1" "$2"; }

# Tell the soak watchdog this is an intentional stop, so it does not restore services mid-shutdown.
echo "down" > "$REPO/.stack-mode" 2>/dev/null || true

say "stop" "Nelabs node services"
for name in console bff platform storefront; do stop_pidfile "$name"; done
stop_listener "$CONSOLE_PORT"
stop_listener "$LEGACY_PORT"
stop_listener "$PLATFORM_PORT"
stop_listener "$STOREFRONT_PORT"

if docker info >/dev/null 2>&1; then
  say "stop" "platform containers (volumes kept${1:+ except requested})"
  docker compose -f infra/docker-compose.yml --env-file .env --profile obs down "$@" >/dev/null 2>&1 || true
  if [ -d "$HOME/hyperswitch" ] && command -v docker >/dev/null 2>&1; then
    say "stop" "Hyperswitch router and dependencies (volumes kept)"
    (cd "$HOME/hyperswitch" && docker compose stop hyperswitch-server pg redis-standalone superposition) >/dev/null 2>&1 || true
  fi
else
  say "stop" "docker is not running — nothing in containers to stop"
fi

say "done" "Nelabs is stopped${1:+ $1}"
