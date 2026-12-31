#!/usr/bin/env bash
# Backup and restore drill — verified by row count and checksum, not by "it ran".
#
# A backup that has never been restored is a hope. This restores into a second
# database and compares content digests; a mismatch fails the drill.
set -uo pipefail
cd "$(dirname "$0")/.."
PG=platform-pg
DB="${PLATFORM_DB_NAME:-platform}"
USER="${PLATFORM_DB_USER:-platform}"
STAMP=$(date +%Y%m%dT%H%M%S)
DIR=backups; mkdir -p "$DIR"
FILE="$DIR/platform_${STAMP}.dump"

say() { printf '  %-8s %s\n' "$1" "$2"; }
die() { printf '  %-8s %s\n' "FAIL" "$2"; exit 1; }

docker exec "$PG" pg_isready -U "$USER" -d "$DB" >/dev/null 2>&1 || die "" "platform postgres not running"

# A small table so the drill proves data, not just an empty schema.
docker exec -i "$PG" psql -U "$USER" -d "$DB" -q <<'SQL' >/dev/null 2>&1
CREATE TABLE IF NOT EXISTS drill_ledger_note (
  id serial PRIMARY KEY, note text NOT NULL, created_at timestamptz DEFAULT now());
INSERT INTO drill_ledger_note (note)
  SELECT 'drill row ' || g FROM generate_series(1, 500) g
  WHERE NOT EXISTS (SELECT 1 FROM drill_ledger_note);
SQL

digest() { # database name
  docker exec -i "$PG" psql -U "$USER" -d "$1" -tAc \
    "SELECT count(*) || ':' || coalesce(md5(string_agg(note, ',' ORDER BY id)), '') FROM drill_ledger_note;" 2>/dev/null | tr -d '[:space:]'
}

say "1/4" "dumping $DB"
docker exec "$PG" pg_dump -U "$USER" -d "$DB" -Fc > "$FILE" || die "" "pg_dump failed"
size=$(wc -c < "$FILE" | tr -d ' ')
[ "$size" -gt 1000 ] || die "" "dump suspiciously small ($size bytes)"
say "" "$(basename "$FILE") · $size bytes"

say "2/4" "restoring into ${DB}_restore"
docker exec -i "$PG" psql -U "$USER" -d postgres -q -c "DROP DATABASE IF EXISTS ${DB}_restore;" >/dev/null 2>&1
docker exec -i "$PG" psql -U "$USER" -d postgres -q -c "CREATE DATABASE ${DB}_restore;" >/dev/null 2>&1
docker exec -i "$PG" pg_restore -U "$USER" -d "${DB}_restore" --no-owner < "$FILE" 2>/tmp/restore_err.log || {
  grep -v 'already exists' /tmp/restore_err.log | head -5; die "" "pg_restore reported an error"; }

say "3/4" "comparing digests"
a=$(digest "$DB"); b=$(digest "${DB}_restore")
say "" "source $a"
say "" "restore $b"
[ -n "$a" ] && [ "$a" = "$b" ] || die "" "digest mismatch — restore is not equivalent"

say "4/4" "recording result"
printf '%s restore verified · %s · %s bytes · digest %s\n' "$STAMP" "$(basename "$FILE")" "$size" "$a" >> "$DIR/RESTORE_LOG.txt"
say "" "verified by row count and checksum — pass"
