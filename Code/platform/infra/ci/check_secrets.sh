#!/usr/bin/env bash
# Gate 2 — no secret material anywhere in the tree.
# Deliberately crude and loud: patterns that should never appear, plus a check
# that .env is not tracked.
set -uo pipefail
cd "$(dirname "$0")/../.."
fail=0

PATTERNS='-----BEGIN ([A-Z]+ )?PRIVATE KEY-----|AKIA[0-9A-Z]{16}|sk_live_[0-9a-zA-Z]{10,}|rzp_live_[0-9a-zA-Z]{10,}|xnd_[0-9a-f]{20,}|postgres://[^:]+:[^@]+@|password[[:space:]]*=[[:space:]]*[^[:space:]]{6,}'

# The vendored control centre is excluded from the content scan: upstream SVGs carry
# base64-encoded images and upstream code assigns variables named `password`, both of
# which trip these patterns without being key material. It is pinned and reviewed at
# vendoring time; .env tracking and stray key files are still checked repo-wide.
files=$(git ls-files -co --exclude-standard | grep -vE '^(\.env\.example|\.env\.ci|infra/ci/check_secrets\.sh|infra/ci/prove_gates\.sh|apps/console-hs/)')
if [ -z "$files" ]; then echo "  FAIL no files to scan"; exit 1; fi
hits=$(printf '%s\n' "$files" | tr '\n' '\0' | xargs -0 grep -InE -e "$PATTERNS" 2>/dev/null)
rc=$?
if [ $rc -gt 1 ]; then echo "  FAIL scan itself errored (rc=$rc)"; exit 1; fi
if [ -n "$hits" ]; then
  echo "  FAIL secret-shaped string found:"; echo "$hits" | head -5; fail=1
else
  echo "  ok   no secret-shaped string"
fi

if git ls-files --error-unmatch .env >/dev/null 2>&1; then echo "  FAIL .env is tracked"; fail=1; else echo "  ok   .env not tracked"; fi

# A key file outside the gitignored certs directory is a leak waiting to happen.
stray=$(find . -name '*.key' -o -name '*.pem' 2>/dev/null | grep -v '^./infra/certs/' | grep -v '.git/' || true)
if [ -n "$stray" ]; then echo "  FAIL key material outside infra/certs:"; echo "$stray"; fail=1; else echo "  ok   no stray key material"; fi
exit $fail
