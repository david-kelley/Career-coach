#!/usr/bin/env bash
# One-time setup: point career-coach at your Obsidian vault.
# Writes coach.config.json and .claude/settings.local.json (both gitignored)
# and scaffolds the Coach/ output folder inside the vault.
set -euo pipefail
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"

VAULT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --vault) VAULT="$2"; shift 2 ;;
    -h|--help) echo "usage: $0 [--vault /path/to/obsidian/vault]"; exit 0 ;;
    *) echo "usage: $0 [--vault /path/to/obsidian/vault]" >&2; exit 1 ;;
  esac
done

if [ -z "$VAULT" ]; then
  read -r -p "Path to your Obsidian vault: " VAULT
fi
VAULT="${VAULT/#\~/$HOME}"
if [ ! -d "$VAULT" ]; then
  echo "error: vault directory not found: $VAULT" >&2
  exit 1
fi
VAULT="$(cd "$VAULT" && pwd)"

if [ ! -d "$VAULT/.obsidian" ]; then
  echo "warning: $VAULT has no .obsidian/ folder — double-check this is your vault."
fi

CLAUDE_BIN="$(command -v claude || true)"
if [ -z "$CLAUDE_BIN" ]; then
  echo "warning: 'claude' not found on PATH. Install Claude Code before scheduling digests."
  CLAUDE_BIN="claude"
fi

CONFIG="$REPO_DIR/coach.config.json"
[ -f "$CONFIG" ] && echo "overwriting existing $CONFIG"
cat > "$CONFIG" <<EOF
{
  "vaultPath": "$VAULT",
  "coachFolder": "Coach",
  "digestDay": "Friday",
  "reviewCadence": "semi-annual",
  "claudeBin": "$CLAUDE_BIN"
}
EOF

# Grant Claude read access to the vault and write access ONLY under Coach/.
# Path rules use the '//' prefix = absolute path (see Claude Code permission docs).
LOCAL_SETTINGS="$REPO_DIR/.claude/settings.local.json"
[ -f "$LOCAL_SETTINGS" ] && echo "overwriting existing $LOCAL_SETTINGS"
mkdir -p "$REPO_DIR/.claude"
cat > "$LOCAL_SETTINGS" <<EOF
{
  "permissions": {
    "additionalDirectories": ["$VAULT"],
    "allow": [
      "Write(/$VAULT/Coach/**)",
      "Edit(/$VAULT/Coach/**)"
    ],
    "deny": [
      "Write(/$VAULT/.obsidian/**)",
      "Edit(/$VAULT/.obsidian/**)"
    ]
  }
}
EOF

mkdir -p "$VAULT/Coach/Digests" "$VAULT/Coach/Review Prep" "$VAULT/Coach/Check-ins"

cat <<EOF

career-coach is configured.
  vault:    $VAULT
  output:   $VAULT/Coach/
  config:   $CONFIG
  settings: $LOCAL_SETTINGS

Next steps:
  1. Sanity-check interactively:  claude   then run  /weekly-digest
  2. Test headless:               bash test/test-headless.sh
  3. Schedule weekly digests:     bash scripts/install-schedule.sh
EOF
