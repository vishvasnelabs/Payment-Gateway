#!/usr/bin/env bash
# Health summary of everything ./up.sh starts. Read-only.
set -uo pipefail
cd "$(dirname "$0")"

if [ -f "$HOME/.hermes/scripts/.nelabs_env" ]; then
  # shellcheck disable=SC1090
  source "$HOME/.hermes/scripts/.nelabs_env"
fi
PLATFORM_PORT="${PLATFORM_PORT:-8091}"
CONSOLE_PORT="${CONSOLE_PORT:-8787}"

say() { printf '  %-14s %s\n' "$1" "$2"; }

echo "── containers ──"
for c in platform-pg platform-redis hyperswitch-pg-1 hyperswitch-redis-standalone-1 \
         hyperswitch-superposition-1 hyperswitch-hyperswitch-server-1; do
  st=$(docker inspect -f '{{.State.Status}}{{if .State.Health}} / {{.State.Health.Status}}{{end}}' "$c" 2>/dev/null)
  if [ -n "$st" ]; then say "$c" "$st"; else say "$c" "not running"; fi
done

echo "── endpoints ──"
check() { printf '  %-48s %s\n' "$1" "$(curl -s -o /dev/null -w '%{http_code}' --max-time 4 "$1" 2>/dev/null || echo 000)"; }
check "http://localhost:8080/health"
check "http://localhost:$PLATFORM_PORT/health"
check "http://localhost:$PLATFORM_PORT/ready"
check "http://localhost:$CONSOLE_PORT/api/health"
STOREFRONT_PORT="${STOREFRONT_PORT:-4310}"
if [ -d "Tests/Ecommerce_Integration_Demo_2026-12-22/app" ]; then
  check "http://localhost:$STOREFRONT_PORT/api/health"
  nstatus=$(curl -s --max-time 4 "http://localhost:$STOREFRONT_PORT/api/integration/status" 2>/dev/null || true)
  case "$nstatus" in
    *'"connected":true'*'"mode":"live"'*) say "storefront" "connected to Nelabs LIVE on :$STOREFRONT_PORT";;
    *'"connected":true'*) say "storefront" "connected to Nelabs DEMO on :$STOREFRONT_PORT";;
    *) say "storefront" "not connected on :$STOREFRONT_PORT";;
  esac
fi
if [ "$(docker inspect -f '{{.State.Running}}' platform-prom 2>/dev/null)" = "true" ]; then
  check "http://localhost:9095/-/healthy"
fi
if [ "$(docker inspect -f '{{.State.Running}}' platform-grafana 2>/dev/null)" = "true" ]; then
  check "http://localhost:3010/api/health"
fi

echo "── readiness detail ──"
curl -s --max-time 4 "http://localhost:$PLATFORM_PORT/ready" 2>/dev/null | sed 's/^/  /'; echo

echo "── boundaries ──"
say "platform_net" "$(docker network inspect platform_net -f '{{len .Containers}}' 2>/dev/null || echo 0) containers, isolated"
attached=$(docker network inspect platform_net -f '{{range .Containers}}{{.Name}} {{end}}' 2>/dev/null)
case "$attached" in
  *hyperswitch*) say "LEAK" "engine container attached to the platform network";;
  *)             say "ok" "no engine container on the platform network";;
esac
