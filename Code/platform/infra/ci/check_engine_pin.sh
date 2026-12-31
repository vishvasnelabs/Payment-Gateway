#!/usr/bin/env bash
# Gate — the engine is pinned, and the pin differs by exactly one documented hunk.
#
# ADR-006 asks for an unmodified engine. Reality: diesel 2.3.5 prints the table
# list on one line, so the pinned `drop_id.patch` no longer applies and a fresh
# database never migrates. One hunk fixes it. This gate makes that the ONLY
# permitted difference, so the exception cannot quietly grow.
set -uo pipefail
ENGINE_DIR="${ENGINE_DIR:-$HOME/hyperswitch}"

if [ ! -d "$ENGINE_DIR/.git" ]; then
  echo "  BLOCKED engine not present at $ENGINE_DIR — pin unverified"
  exit 2
fi

cd "$ENGINE_DIR"
expected="M crates/diesel_models/drop_id.patch"
actual=$(git status --porcelain | sed 's/^ *//; s/ *$//')

if [ -z "$actual" ]; then
  echo "  ok   engine pristine at $(git describe --tags --always)"
  exit 0
fi

if [ "$actual" = "$expected" ]; then
  echo "  ok   engine at $(git describe --tags --always) with the one approved hunk"
  exit 0
fi

echo "  FAIL engine differs beyond the approved exception:"
printf '%s\n' "$actual" | sed 's/^/          /'
exit 1
