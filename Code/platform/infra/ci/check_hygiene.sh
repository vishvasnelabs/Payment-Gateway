#!/usr/bin/env bash
# Gate 4 — repository hygiene: relative links in docs resolve, no committed
# binary larger than 1 MB, no leftover conflict markers.
set -uo pipefail
cd "$(dirname "$0")/../.."
fail=0

for f in $(git ls-files '*.md'); do
  for link in $(grep -oE '\]\([^)#][^)]*\)' "$f" | sed 's/](//; s/)$//' | grep -v '^http'); do
    base=$(dirname "$f")
    [ -e "$base/$link" ] || { echo "  FAIL $f → $link does not exist"; fail=1; }
  done
done
[ $fail -eq 0 ] && echo "  ok   every relative markdown link resolves"

big=$(git ls-files | xargs -I{} sh -c 'test -f "{}" && s=$(wc -c < "{}") && [ "$s" -gt 1048576 ] && echo "{} $s"' 2>/dev/null || true)
if [ -n "$big" ]; then echo "  FAIL committed file over 1 MB:"; echo "$big"; fail=1; else echo "  ok   no committed file over 1 MB"; fi

if git grep -InE '^(<<<<<<<|=======|>>>>>>>)' -- . >/dev/null 2>&1; then
  echo "  FAIL conflict markers present"; fail=1
else echo "  ok   no conflict markers"; fi
exit $fail
