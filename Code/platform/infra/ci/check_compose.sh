#!/usr/bin/env bash
# Gate 1 — every compose file parses, and every referenced file exists.
set -uo pipefail
cd "$(dirname "$0")/../.."
fail=0
for f in $(find infra -name 'docker-compose*.yml' -o -name 'compose*.yml' | sort); do
  out=$(docker compose -f "$f" --env-file .env.ci config -q 2>&1)
  if [ $? -ne 0 ]; then echo "  FAIL $f: $out"; fail=1; else echo "  ok   $f"; fi
done
for ref in infra/observability/otel.yaml infra/observability/prometheus.yml; do
  [ -f "$ref" ] && echo "  ok   $ref" || { echo "  FAIL missing $ref"; fail=1; }
done
exit $fail
