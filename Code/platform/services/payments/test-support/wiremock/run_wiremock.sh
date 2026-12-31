#!/usr/bin/env bash
# Start/stop the test-only WireMock provider container.
# Never add this service to the production stack or connect it to the live database.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BASE="${WIREMOCK_BASE_URL:-http://127.0.0.1:8099}"
COMPOSE=(docker compose -f "$HERE/docker-compose.test.yml")

wait_ready() {
  for _ in $(seq 1 40); do
    if curl -fsS --max-time 2 "$BASE/health" >/dev/null 2>&1; then
      echo "WireMock TEST provider ready at $BASE"
      return 0
    fi
    sleep 1
  done
  echo "WireMock did not become ready at $BASE/health" >&2
  return 1
}

case "${1:-start}" in
  start|up)
    "${COMPOSE[@]}" up -d
    wait_ready
    ;;
  stop|down)
    "${COMPOSE[@]}" down --remove-orphans
    ;;
  status)
    if curl -fsS --max-time 2 "$BASE/health" >/dev/null 2>&1; then
      echo "running $BASE"
    else
      echo "stopped $BASE"
      exit 1
    fi
    ;;
  test)
    "${COMPOSE[@]}" up -d
    trap '"${COMPOSE[@]}" down --remove-orphans >/dev/null 2>&1 || true' EXIT
    wait_ready
    export WIREMOCK_BASE_URL="$BASE"
    cd "$HERE/../.."
    npx vitest run test/wiremock_container.test.ts test/wiremock_routing_container.test.ts
    ;;
  *)
    echo "usage: $0 {start|stop|status|test}" >&2
    exit 2
    ;;
esac
