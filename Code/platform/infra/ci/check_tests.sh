#!/usr/bin/env bash
# Gate 6 — tests exist and pass.
#
# Exit 2 when there is nothing to run: "no tests yet" is not a pass. Green only
# when a suite exists and passes; red the moment one test fails.
set -uo pipefail
cd "$(dirname "$0")/../.."

# .tsx matters: React screens live in .tsx and were invisible to this gate, so the
# console's tests ran nowhere but on a developer's laptop.
ts_tests=$(find . -type f \( -name '*.test.ts' -o -name '*.spec.ts' -o -name '*.test.tsx' -o -name '*.spec.tsx' \) \
  -not -path './node_modules/*' -not -path '*/node_modules/*' -not -path './.git/*' 2>/dev/null)
py_tests=$(find . -type f \( -name 'test_*.py' -o -name '*_test.py' \) \
  -not -path '*/node_modules/*' -not -path './.git/*' 2>/dev/null)

if [ -z "$ts_tests" ] && [ -z "$py_tests" ]; then
  echo "  BLOCKED no tests in the tree — product code starts in P5"
  exit 2
fi

# A stopped database is not a failing suite. Several files here are Postgres suites, so with the
# container down this gate went red twice today for code that was fine — and a red gate that means
# "could not measure" trains everyone to ignore red. Blocked (3) is the honest answer; run_all.sh
# already distinguishes it from a failure.
if [ -f .env ]; then
  db_port=$(grep -E '^PLATFORM_DB_PORT=' .env | cut -d= -f2- | tr -d '"' | tr -d "'")
  db_port=${db_port:-5544}
  if ! nc -z localhost "$db_port" 2>/dev/null; then
    echo "  BLOCKED postgres not reachable on :$db_port — database suites unproven, not failed"
    echo "          start it with: ./infra/ci/stack.sh full"
    exit 3
  fi
fi

fail=0
if [ -n "$ts_tests" ]; then
  n_ts=$(printf '%s\n' "$ts_tests" | wc -l | tr -d ' ')
  for dir in $(printf '%s\n' "$ts_tests" | xargs -n1 dirname | sort -u); do
    pkg="$dir"
    while [ "$pkg" != "." ] && [ "$pkg" != "/" ] && [ ! -f "$pkg/package.json" ]; do pkg=$(dirname "$pkg"); done
    if [ -f "$pkg/package.json" ]; then
      out=$(cd "$pkg" && npx vitest run 2>&1)
      if [ $? -eq 0 ]; then
        echo "  ok   $n_ts TypeScript test files green in ${pkg#./}"
      else
        echo "  FAIL vitest failed in ${pkg#./}"; echo "$out" | grep -E "Tests|FAIL|×" | head -5; fail=1
      fi
    fi
  done
fi

if [ -n "$py_tests" ]; then
  if command -v pytest >/dev/null 2>&1; then
    pytest -q >/tmp/gate_pytest.log 2>&1 && echo "  ok   python suite green" \
      || { echo "  FAIL pytest"; tail -10 /tmp/gate_pytest.log; fail=1; }
  else
    echo "  BLOCKED python tests found, no pytest"
    fail=1
  fi
fi

exit $fail
