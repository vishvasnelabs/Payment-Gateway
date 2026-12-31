#!/usr/bin/env bash
# Gate 5 — every env var the compose file needs is declared, and nothing is
# hardcoded. A missing variable should fail here, not at 2am on deploy.
set -uo pipefail
cd "$(dirname "$0")/../.."
fail=0
declared=$(grep -oE '^[A-Z_]+' .env.example | sort -u)
used=$(grep -rhoE '\$\{[A-Z_]+' infra/*.yml | sed 's/${//' | sort -u)

for v in $used; do
  if ! echo "$declared" | grep -qx "$v"; then echo "  FAIL $v used in compose, absent from .env.example"; fail=1; fi
done
[ $fail -eq 0 ] && echo "  ok   $(echo "$used" | wc -l | tr -d ' ') compose variables all declared"

# A literal password in compose is a gate failure regardless of environment.
if grep -nE 'POSTGRES_PASSWORD: [^$]|PASSWORD: [a-zA-Z0-9]' infra/*.yml | grep -v '\${' >/dev/null; then
  echo "  FAIL literal password in compose"; fail=1
fi
exit $fail
