#!/usr/bin/env bash
# Runs every gate. Exit 0 = all green · 1 = a gate failed · 3 = a gate blocked.
set -uo pipefail
cd "$(dirname "$0")/../.."
chmod +x infra/ci/check_*.sh 2>/dev/null

gates=(
  "compose:infra/ci/check_compose.sh"
  "secrets:infra/ci/check_secrets.sh"
  "contract:infra/ci/check_contract.sh"
  "hygiene:infra/ci/check_hygiene.sh"
  "env:infra/ci/check_env.sh"
  "tests:infra/ci/check_tests.sh"
  "fund-neutrality:infra/ci/check_fund_neutrality.sh"
  "engine-pin:infra/ci/check_engine_pin.sh"
)

pass=0; fail=0; block=0
printf '%s\n' "── gates ──────────────────────────────────────────────"
for g in "${gates[@]}"; do
  name="${g%%:*}"; script="${g#*:}"
  out=$(bash "$script" 2>&1); rc=$?
  case $rc in
    0) printf '  PASS  %-16s %s\n' "$name" "$(echo "$out" | head -1 | sed 's/^ *//')"; pass=$((pass+1));;
    2) printf '  WAIT  %-16s %s\n' "$name" "$(echo "$out" | head -1 | sed 's/^ *//')"; block=$((block+1));;
    # 3 is the gate saying "I could not measure this", which is not the same as a failing suite —
    # the distinction the header promises. It used to fall into the FAIL branch and printed the
    # reason under a red label.
    3) printf '  BLOCKED %-14s %s\n' "$name" "$(echo "$out" | head -2 | tail -1 | sed 's/^ *//')"; block=$((block+1));;
    *) printf '  FAIL  %-16s\n' "$name"; echo "$out" | sed 's/^/          /'; fail=$((fail+1));;
  esac
done
printf '%s\n' "───────────────────────────────────────────────────────"
echo "  $pass passed · $fail failed · $block blocked"
[ $fail -gt 0 ] && exit 1
[ $block -gt 0 ] && exit 3
exit 0
