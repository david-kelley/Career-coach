#!/usr/bin/env bash
# Print vault markdown notes modified in the last N days (default 8) as
# "<modified-date>\t<path relative to vault root>", excluding the coach
# output folder, Obsidian internals, and trash.
set -euo pipefail
source "$(dirname "$0")/lib.sh"

DAYS="${1:-8}"
case "$DAYS" in
  ''|*[!0-9]*) echo "usage: $0 [days-back]" >&2; exit 1 ;;
esac

VAULT="$(coach_config vaultPath)"
COACH="$(coach_config coachFolder)"
COACH="${COACH:-Coach}"

[ -d "$VAULT" ] || { echo "error: vault not found: $VAULT" >&2; exit 1; }

find "$VAULT" \
  -path "$VAULT/$COACH" -prune -o \
  -path "$VAULT/.obsidian" -prune -o \
  -path "$VAULT/.trash" -prune -o \
  -name '*.md' -type f -mtime "-$DAYS" -print \
| sort | while IFS= read -r f; do
    rel="${f#"$VAULT"/}"
    if mod="$(stat -f '%Sm' -t '%Y-%m-%d' "$f" 2>/dev/null)"; then
      : # macOS stat
    else
      mod="$(stat -c '%y' "$f" | cut -d' ' -f1)" # Linux stat
    fi
    printf '%s\t%s\n' "$mod" "$rel"
  done
