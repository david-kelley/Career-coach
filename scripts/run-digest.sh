#!/usr/bin/env bash
# Headless weekly-digest runner — the entrypoint launchd/cron invokes.
set -uo pipefail
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_DIR"
source scripts/lib.sh

# launchd and cron start with a minimal PATH; make sure claude is reachable.
CLAUDE_BIN="$(coach_config claudeBin)"
CLAUDE_BIN="${CLAUDE_BIN:-claude}"
case "$CLAUDE_BIN" in
  /*) PATH="$(dirname "$CLAUDE_BIN"):$PATH" ;;
esac
PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
export PATH

# Optional overrides: ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN (gitignored).
if [ -f .env ]; then
  set -a; source .env; set +a
fi

VAULT="$(coach_config vaultPath)"
if [ -z "$VAULT" ] || [ ! -d "$VAULT" ]; then
  echo "error: vault not found ('$VAULT') — run scripts/setup.sh" >&2
  exit 1
fi

mkdir -p logs
LOG="logs/digest-$(date +%F).log"

{
  echo "=== career-coach weekly digest: $(date) ==="
  # dontAsk fails closed: anything not pre-approved in settings is denied,
  # so an unattended run can never hang on a prompt or write outside Coach/.
  OUTPUT="$("$CLAUDE_BIN" -p "/weekly-digest" \
    --permission-mode dontAsk \
    --output-format json \
    --add-dir "$VAULT" 2>&1)"
  STATUS=$?
  echo "$OUTPUT"
  COST="$(printf '%s' "$OUTPUT" | python3 -c '
import json, sys
try:
    print(json.loads(sys.stdin.read()).get("total_cost_usd", "n/a"))
except Exception:
    print("n/a")
' 2>/dev/null || echo n/a)"
  echo "--- exit: $STATUS  cost_usd: $COST  finished: $(date) ---"
} >> "$LOG" 2>&1

if [ "${STATUS:-1}" -ne 0 ]; then
  touch logs/LAST_RUN_FAILED
else
  rm -f logs/LAST_RUN_FAILED
fi
exit "${STATUS:-1}"
