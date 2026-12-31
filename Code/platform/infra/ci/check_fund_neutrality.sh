#!/usr/bin/env bash
# Gate — fund neutrality, enforced by absence.
#
# The platform must not receive, hold, pool, split or settle merchant funds.
# Neutrality is provable only if the code that would do it cannot exist, so
# this gate fails the build on the vocabulary and the constructs of settlement.
#
# Exit 2 (blocked, not failed) when there is no source yet: an empty tree must
# not read as a pass.
set -uo pipefail
cd "$(dirname "$0")/../.."

# apps/console-hs is a pinned upstream checkout whose payment vocabulary we did not
# author and must not edit. Scanning it would make this gate unpassable by construction
# while telling us nothing about our own code.
SRC_DIRS=$(find . -maxdepth 3 -type d \( -name src -o -name app -o -name services \) \
  -not -path './node_modules/*' -not -path '*/*/node_modules/*' -not -path './.git/*' \
  -not -path './apps/console-hs/*' 2>/dev/null)

FORBIDDEN='settlement_account|payout|imps_|neft_|escrow|split_payment|wallet_balance|merchant_balance|beneficiary_account|ifsc'

if [ -z "$SRC_DIRS" ]; then
  echo "  BLOCKED no source directory yet — neutrality unproven, not passed"
  exit 2
fi

# Test-runner caches and build output are not source, and were producing hits.
hits=$(grep -rInE "$FORBIDDEN" $SRC_DIRS \
  --exclude-dir=node_modules --exclude-dir=.vitest-cache --exclude-dir=dist 2>/dev/null || true)
if [ -n "$hits" ]; then
  echo "  FAIL fund-movement vocabulary in source:"
  echo "$hits" | head -10
  exit 1
fi
echo "  ok   no fund-movement vocabulary in $(echo "$SRC_DIRS" | wc -l | tr -d ' ') source tree(s)"
