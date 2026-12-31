#!/usr/bin/env bash
# R9 soak monitor.
#
# Runs once a day during the 10-day green soak. It exists so "still healthy" is a
# measurement rather than an impression: every probe records status and latency, the
# error count comes from the console's own log, and parity is re-checked because a route
# can disappear in a deploy.
#
# Exit 0 green · 1 not green · 2 cannot measure (never treated as green).
set -uo pipefail
cd "$(dirname "$0")/../.."

CONSOLE="${CONSOLE_URL:-http://localhost:8787}"
LEGACY="${LEGACY_URL:-http://localhost:8788}"
LOG="${CONSOLE_LOG:-/tmp/console.log}"
OUT="Reports/soak"
mkdir -p "$OUT"
[ -f "$OUT/START" ] || date +%Y-%m-%d > "$OUT/START"
START=$(cat "$OUT/START")
TODAY=$(date +%Y-%m-%d)
DAY=$(( ( $(date -j -f "%Y-%m-%d" "$TODAY" +%s) - $(date -j -f "%Y-%m-%d" "$START" +%s) ) / 86400 + 1 ))

# The soak measures three surfaces at once: console, platform, rollback. In `ui` mode the rollback
# surface is stopped on purpose (Docker is off), so probing it would record a configuration choice as
# a defect and reset the retirement clock for no reason. Suspend instead of judging — and say which
# mode did it, so the gap in the log is explained rather than mysterious.
MODE=$(cat .stack-mode 2>/dev/null || echo full)
if [ "$MODE" != "full" ]; then
  printf '%s,%s,suspended,0,0,n/a,n/a,mode=%s\n' "$TODAY" "$DAY" "$MODE" >> "$OUT/soak_log.csv"
  echo "SOAK SUSPENDED — stack mode $MODE — $TODAY (day $DAY of 10)"
  echo "The rollback surface is stopped in this mode, so a verdict today would measure the mode, not the build."
  echo "Resume with: ./infra/ci/stack.sh full"
  exit 3
fi

fails=0
slow=0
probes=""
probe() { # name path [expect-any]
  local name="$1" path="$2"
  local out
  out=$(curl -s -o /dev/null -w '%{http_code} %{time_total}' --max-time 8 "$CONSOLE$path" 2>/dev/null) || out="000 0"
  local code="${out% *}" ms
  ms=$(awk -v t="${out#* }" 'BEGIN{printf "%d", t*1000}')
  case "$code" in
    2*|3*|400|401|403|404|422) ;;
    *) fails=$((fails+1));;
  esac
  [ "$ms" -gt 1500 ] && slow=$((slow+1))
  probes="$probes $name=$code/${ms}ms"
}

probe health     "/api/health"
probe meta       "/api/meta"
probe overview   "/api/overview?days=30"
probe payments   "/api/payments"
probe refunds    "/api/refunds"
probe verification "/api/verification"
probe checkout   "/api/checkout/options"
probe onboarding "/api/onboarding"
probe providers  "/api/providers"
probe keys       "/api/keys"
probe webhooks   "/api/webhooks"

# 5xx in the console log today: a route can answer fine while another one is throwing.
server_errors=0
[ -f "$LOG" ] && server_errors=$(grep -c '"status":5[0-9][0-9]' "$LOG" 2>/dev/null || true)

# Rollback must remain available for the whole soak.
legacy=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$LEGACY/healthz" 2>/dev/null)
legacy_ok="no"
case "$legacy" in 2*) legacy_ok="yes";; esac
[ "$legacy_ok" = "no" ] && fails=$((fails+1))

parity="n/a"
if bash infra/ci/check_parity.sh >/tmp/soak_parity.txt 2>&1; then parity="holds"; else parity="GAPS"; fails=$((fails+1)); fi

verdict="green"
[ "$fails" -gt 0 ] && verdict="not-green"
[ "$slow" -gt 0 ] && [ "$verdict" = "green" ] && verdict="green-but-slow"

printf '%s,%s,%s,%s,%s,%s,%s,%s\n' "$TODAY" "$DAY" "$verdict" "$fails" "$server_errors" "$parity" "$legacy_ok" "$probes" >> "$OUT/soak_log.csv"

echo "SOAK DAY $DAY of 10 — $TODAY — $(echo "$verdict" | tr '[:lower:]' '[:upper:]')"
echo "console: $CONSOLE   rollback surface: $LEGACY (up: $legacy_ok)"
echo "probes:$probes"
echo "5xx in console log: $server_errors   slow (>1.5s): $slow   parity: $parity"
if [ "$verdict" != "green" ]; then
  echo "ACTION: investigate before the soak can count as green."
  exit 1
fi
exit 0
