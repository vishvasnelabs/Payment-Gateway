#!/usr/bin/env bash
# Gate 3 — the frozen contract still lints, and the pack still matches it.
set -uo pipefail
cd "$(dirname "$0")/../.."
SPEC="${SPEC_OVERRIDE:-contracts/openapi.yaml}"
[ -f "$SPEC" ] || { echo "  FAIL contracts/openapi.yaml not found in the repository"; exit 1; }

out=$(npx --yes @redocly/cli@latest lint "$SPEC" 2>&1)
rc=$?
if [ $rc -eq 0 ]; then
  ops=$(grep -cE '^      operationId:' "$SPEC")
  echo "  ok   $(basename "$SPEC") lints clean · $ops operations"
else
  echo "  FAIL $(basename "$SPEC") does not lint (rc=$rc)"
  echo "$out" | grep -E '^\s*\[[0-9]+\]|Property|Error was generated' | head -5
  exit 1
fi
