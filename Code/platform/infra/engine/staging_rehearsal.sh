#!/usr/bin/env bash
# Staging rehearsal — proves the upgrade path on a database that is not the dev one.
#
# The failure an upgrade actually causes is not "the router misbehaves": it is a
# patch that no longer applies or a migration that will not run on a database the
# old version cannot read. Both are exercised here, on a fresh project with its
# own volumes, before anyone touches the pinned commit.
#
# Deliberately scoped: this rehearses the migration and patch path on staging
# infrastructure. It does not stand up a second full engine — that is P11's job.
set -uo pipefail
cd "$(dirname "$0")/../.."
ENGINE_DIR="${ENGINE_DIR:-$HOME/hyperswitch}"
PROJECT="hs_staging"
OVERRIDE="/tmp/hs_staging_override.yml"
PASSED=0; FAILED=0
say() { printf '  %-10s %s\n' "$1" "$2"; }
pass() { say "PASS" "$1"; PASSED=$((PASSED+1)); }
fail() { say "FAIL" "$1"; FAILED=$((FAILED+1)); }

cat > "$OVERRIDE" <<'YML'
# Staging gets no published ports: nothing outside the compose network needs to
# reach it, and host ports would collide with the dev stack.
services:
  pg:
    ports: !reset []
  redis-standalone:
    ports: !reset []
YML

say "1/5" "starting a fresh staging database (project $PROJECT, new volume)"
(cd "$ENGINE_DIR" && docker compose -p "$PROJECT" -f docker-compose.yml -f "$OVERRIDE" up -d pg >/tmp/stg_up.log 2>&1) \
  || { fail "staging postgres did not start"; tail -5 /tmp/stg_up.log; exit 1; }

for i in $(seq 1 30); do
  if docker exec "${PROJECT}-pg-1" pg_isready -U db_user -d hyperswitch_db >/dev/null 2>&1; then break; fi
  sleep 2
  [ "$i" -eq 30 ] && { fail "staging postgres never became ready"; exit 1; }
done
pass "staging database ready on its own volume"

say "2/5" "migrations run from the pinned tree onto an empty database"
out=$(cd "$ENGINE_DIR" && docker compose -p "$PROJECT" -f docker-compose.yml -f "$OVERRIDE" run --rm --no-deps migration_runner 2>&1 | tail -6)
if echo "$out" | grep -qiE "failed to apply patch|error:"; then
  fail "migration failed on staging"; echo "$out" | sed 's/^/           /'
else
  pass "migration runner completed"
fi
git -C "$ENGINE_DIR" checkout -- crates/diesel_models/src/schema.rs 2>/dev/null || true

say "3/5" "schema landed"
count=$(docker exec "${PROJECT}-pg-1" psql -U db_user -d hyperswitch_db -tAc \
  "SELECT count(*) FROM __diesel_schema_migrations;" 2>/dev/null | tr -d '[:space:]')
tables=$(docker exec "${PROJECT}-pg-1" psql -U db_user -d hyperswitch_db -tAc \
  "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';" 2>/dev/null | tr -d '[:space:]')
if [ -n "$count" ] && [ "$count" -gt 500 ]; then pass "$count migrations, $tables tables"; else fail "only ${count:-0} migrations applied"; fi

say "4/5" "the approved patch hunk is what made that possible"
if git -C "$ENGINE_DIR" status --porcelain | sed 's/^ *//' | grep -qx "M crates/diesel_models/drop_id.patch"; then
  pass "exactly the approved hunk differs from the pin"
else
  fail "engine differs beyond the approved hunk: $(git -C "$ENGINE_DIR" status --porcelain | tr '\n' ' ')"
fi

say "5/5" "tearing the staging database down (evidence kept below)"
(cd "$ENGINE_DIR" && docker compose -p "$PROJECT" -f docker-compose.yml -f "$OVERRIDE" down -v >/dev/null 2>&1) \
  && pass "staging torn down, volumes removed" || fail "teardown did not complete"

echo
echo "  staging rehearsal: $PASSED passed, $FAILED failed — $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "  migrations applied on staging: ${count:-0} · tables: ${tables:-0}"
[ "$FAILED" -eq 0 ] || exit 1
