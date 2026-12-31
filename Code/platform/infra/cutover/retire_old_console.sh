#!/usr/bin/env bash
# R9 — retire the old merchant console.
#
# Safe by default: with no arguments it only PRINTS what it would do. It refuses to stop
# anything unless it is given --execute AND the confirmation token for today, so a stray
# run cannot take the rollback path away.
#
# It archives before it stops: config, package manifest, service source and the soak log
# are copied to Reports/retire/<timestamp>/ so the surface can be rebuilt if needed.
#
# It never deletes the service directory.
set -uo pipefail
cd "$(dirname "$0")/../.."
REPO="$(pwd)"

EXECUTE=0
CONFIRM=""
for arg in "$@"; do
  case "$arg" in
    --execute) EXECUTE=1 ;;
    --confirm=*) CONFIRM="${arg#--confirm=}" ;;
    *) echo "unknown argument: $arg"; exit 2 ;;
  esac
done

LEGACY_URL="${LEGACY_URL:-http://localhost:8788}"
STAMP=$(date +%Y%m%dT%H%M%S)
ARCHIVE="$REPO/Reports/retire/$STAMP"
TODAY=$(date +%Y-%m-%d)
EXPECTED_CONFIRM="RETIRE-$TODAY"

say() { printf '%s\n' "$*"; }

say "R9 retirement — old merchant console (services/bff on :8788)"
say "mode: $([ $EXECUTE -eq 1 ] && echo EXECUTE || echo 'dry run (nothing will be stopped)')"
say ""

# ── pre-conditions ──────────────────────────────────────────────────────────
blockers=0
say "pre-conditions"

if [ -f "$REPO/Reports/soak/soak_log.csv" ]; then
  green_days=$(awk -F, 'NR>1 && $3=="green"{n++} END{print n+0}' "$REPO/Reports/soak/soak_log.csv")
else
  green_days=0
fi
if [ "$green_days" -ge 10 ]; then
  say "  ok    soak: $green_days green day(s) recorded"
else
  say "  FAIL  soak: $green_days of 10 green days — retirement is not authorised yet"; blockers=$((blockers+1))
fi

if bash infra/ci/check_parity.sh >/tmp/retire_parity.txt 2>&1; then
  say "  ok    parity: holds"
else
  say "  FAIL  parity: gaps — run infra/ci/check_parity.sh"; blockers=$((blockers+1))
fi

if bash infra/ci/run_all.sh >/tmp/retire_gates.txt 2>&1; then
  say "  ok    gates: 8/8"
else
  say "  FAIL  gates: see /tmp/retire_gates.txt"; blockers=$((blockers+1))
fi

if node infra/cutover/check_redirects.mjs >/tmp/retire_redirects.txt 2>&1; then
  say "  ok    redirect map: safe to deploy"
else
  say "  FAIL  redirect map: run node infra/cutover/check_redirects.mjs"; blockers=$((blockers+1))
fi

legacy=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$LEGACY_URL/healthz" 2>/dev/null || echo 000)
case "$legacy" in 2*) say "  ok    rollback surface reachable ($legacy)";; *) say "  note  rollback surface not reachable ($legacy) — nothing to stop";; esac
say ""

# ── what would happen ───────────────────────────────────────────────────────
say "plan"
say "  1. archive   services/bff/{src,package.json,tsconfig.json} + soak log -> $ARCHIVE"
say "  2. verify    the new console answers /api/health before anything is stopped"
say "  3. stop      the process listening on :8788 (SIGTERM, waited for, then SIGKILL)"
say "  4. verify    :8788 no longer answers, and :8787 still does"
say "  5. record    a RETIREMENT.md in the archive naming who approved and when"
say "  6. keep      services/bff on disk — deletion is a separate, later decision"
say ""

if [ $blockers -gt 0 ]; then
  say "BLOCKED — $blockers pre-condition(s) failing. Nothing was changed."
  say "This is the script doing its job: retirement is not authorised yet."
  exit 1
fi

if [ $EXECUTE -ne 1 ]; then
  say "dry run complete — no changes made."
  say "to execute: $0 --execute --confirm=$EXPECTED_CONFIRM"
  exit 0
fi

if [ "$CONFIRM" != "$EXPECTED_CONFIRM" ]; then
  say "REFUSED — confirmation token must be $EXPECTED_CONFIRM (dated, so old instructions cannot be replayed)."
  exit 1
fi

# ── execute ─────────────────────────────────────────────────────────────────
mkdir -p "$ARCHIVE"
say "archiving to $ARCHIVE"
cp -R services/bff/src "$ARCHIVE/src" 2>/dev/null || true
cp services/bff/package.json "$ARCHIVE/package.json" 2>/dev/null || true
cp services/bff/tsconfig.json "$ARCHIVE/tsconfig.json" 2>/dev/null || true
cp Reports/soak/soak_log.csv "$ARCHIVE/soak_log.csv" 2>/dev/null || true
cp infra/cutover/redirects.json "$ARCHIVE/redirects.json" 2>/dev/null || true

{
  echo "# Retirement record"
  echo ""
  echo "- taken: $STAMP"
  echo "- surface: services/bff (old merchant console) on :8788"
  echo "- soak green days: $green_days"
  echo "- approval: confirmed with token $CONFIRM"
  echo "- rollback: restore from this archive and restart services/bff; the database is untouched"
} > "$ARCHIVE/RETIREMENT.md"

if ! curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://localhost:8787/api/health" | grep -q '^2'; then
  say "REFUSED — the new console is not answering; stopping the old one would leave no merchant surface."
  exit 1
fi

pid=$(lsof -nP -iTCP:8788 -sTCP:LISTEN -t 2>/dev/null | head -1)
if [ -n "${pid:-}" ]; then
  say "stopping pid $pid on :8788"
  kill "$pid" 2>/dev/null
  for _ in $(seq 1 10); do sleep 1; kill -0 "$pid" 2>/dev/null || break; done
  kill -0 "$pid" 2>/dev/null && { say "SIGTERM ignored, sending SIGKILL"; kill -9 "$pid" 2>/dev/null; }
else
  say "nothing listening on :8788"
fi

if curl -s -o /dev/null --max-time 3 "$LEGACY_URL/healthz" 2>/dev/null; then
  say "WARNING :8788 still answers — verify manually"
  exit 1
fi
say "done — :8788 stopped, :8787 serving, archive at $ARCHIVE"
say "services/bff remains on disk for rollback."
