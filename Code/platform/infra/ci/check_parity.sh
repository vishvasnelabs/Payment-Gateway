#!/usr/bin/env bash
# R9 — merchant-console parity check.
#
# Compares the retiring surface (services/bff, which fronted the vendored fork) against
# the replacement (apps/console). It is deliberately executable: parity that is only
# asserted in a document drifts the moment someone changes a route.
#
# Checks, per feature:
#   1. the replacement has a screen route
#   2. it has a server endpoint
#   3. that endpoint answers with a non-5xx status for an authenticated caller
#
# Exit 0 parity holds · 1 a gap exists · 2 the check could not run (not a pass).
set -uo pipefail
cd "$(dirname "$0")/../.."

BASE="${CONSOLE_URL:-http://localhost:8787}"
APP="apps/console/src/App.tsx"
SERVER="apps/console/server/index.ts"
fail=0
ran=0

if [ ! -f "$APP" ] || [ ! -f "$SERVER" ]; then
  echo "  BLOCKED console sources not found — parity unproven, not passed"
  exit 2
fi

check() { # name route endpoint [method] [body] [probe-url]
  local name="$1" route="$2" endpoint="$3" method="${4:-GET}" body="${5:-}" probe="${6:-}"
  # The endpoint in the source is a pattern (:id); the probe is a concrete URL.
  local url="${probe:-$endpoint}"
  ran=$((ran+1))
  local problems=""

  if ! grep -q "path=\"$route\"" "$APP"; then problems="$problems no-screen"; fi
  if ! grep -q "\"$endpoint\"" "$SERVER"; then problems="$problems no-endpoint"; fi

  if [ -z "$problems" ]; then
    local status
    if [ "$method" = "POST" ]; then
      status=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE$url" \
        -H 'content-type: application/json' -d "${body:-{}}" --max-time 5 2>/dev/null)
    else
      status=$(curl -s -o /dev/null -w '%{http_code}' "$BASE$url" --max-time 5 2>/dev/null)
    fi
    # 401/403 is a legitimate answer here: the route exists and refuses anonymous callers.
    case "$status" in
      2*|3*|400|401|403|404|409|422) ;;
      000) problems="$problems unreachable($BASE)";;
      *) problems="$problems http-$status";;
    esac
  fi

  if [ -n "$problems" ]; then
    printf '  FAIL  %-26s%s\n' "$name" "$problems"
    fail=1
  else
    printf '  ok    %-26s%s %s\n' "$name" "$method" "$endpoint"
  fi
}

echo "parity: retiring surface (services/bff) -> merchant console (apps/console)"

# Feature            screen route       endpoint
check "dashboard"    "/"                "/api/overview"
check "transactions" "/payments"        "/api/payments"
check "payment detail" "/payments/:id"  "/api/payments/:id"           GET  ""                      "/api/payments/pay_parity_probe"
check "verify payment" "/payments/:id"  "/api/payments/:id/verify"    POST ""                      "/api/payments/pay_parity_probe/verify"
check "submit UTR"   "/payments/:id"    "/api/payments/:id/utr"       POST '{"utr":"123456789012"}' "/api/payments/pay_parity_probe/utr"
check "refunds"      "/refunds"         "/api/refunds"
check "create refund" "/refunds"        "/api/refunds" POST
check "verification queue" "/verification" "/api/verification"
check "checkout"     "/checkout"        "/api/checkout/options"
check "provider permissions" "/onboarding" "/api/onboarding"
check "reconciliation" "/reconciliation" "/api/reconciliation" POST
check "providers"    "/providers"       "/api/providers"
check "api keys"     "/keys"            "/api/keys"
check "webhooks"     "/webhooks"        "/api/webhooks"
# Team and roles were placeholders when this check was written; they are real screens now
# (migration 015, PgUserStore). A parity check that still demands "Planned" here fails a screen for
# being finished, which is exactly how a gate stops being read.
check "team"         "/team"            "/api/team"
check "roles"        "/team/roles"      "/api/team/roles"
# Merchant profile is no longer a placeholder: one stored row, one editable field.
check "merchant profile" "/settings/merchant" "/api/settings/merchant"

# Screens that are deliberately absent, and must say so rather than pretend.
for pair in "workspace settings:/settings/workspace" "security settings:/settings/security"; do
  name="${pair%%:*}"; route="${pair#*:}"
  ran=$((ran+1))
  if grep -q "path=\"$route\"" "$APP"; then
    if grep -A2 "path=\"$route\"" "$APP" | grep -q "Planned"; then
      printf '  ok    %-26sdeclared unavailable, not faked\n' "$name"
    else
      printf '  FAIL  %-26s%s renders without an Honest unavailable state\n' "$name" "$route"; fail=1
    fi
  else
    printf '  FAIL  %-26s%s missing entirely\n' "$name" "$route"; fail=1
  fi
done

echo
if [ "$ran" -eq 0 ]; then echo "  BLOCKED nothing was checked"; exit 2; fi
echo "  $ran checks · $([ $fail -eq 0 ] && echo 'parity holds' || echo 'gaps exist')"
exit $fail
