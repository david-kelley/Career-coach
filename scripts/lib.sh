#!/usr/bin/env bash
# Shared helpers for career-coach scripts. Source this; don't execute it.

LIB_REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COACH_CONFIG_FILE="$LIB_REPO_DIR/coach.config.json"

# coach_config <key> — print a string value from coach.config.json.
coach_config() {
  local key="$1"
  if [ ! -f "$COACH_CONFIG_FILE" ]; then
    echo "error: $COACH_CONFIG_FILE not found — run scripts/setup.sh first" >&2
    return 1
  fi
  if command -v jq >/dev/null 2>&1; then
    jq -r --arg k "$key" '.[$k] // empty' "$COACH_CONFIG_FILE"
  else
    python3 - "$key" "$COACH_CONFIG_FILE" <<'PY'
import json, sys
key, path = sys.argv[1], sys.argv[2]
value = json.load(open(path)).get(key)
print(value if value is not None else "")
PY
  fi
}
