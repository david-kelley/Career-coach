#!/usr/bin/env bash
# Schedule the weekly digest: launchd on macOS, cron on Linux.
# Default: Friday 16:00 local time. Override with --weekday/--hour/--minute.
set -euo pipefail
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"

LABEL="com.david-kelley.career-coach.weekly"
WEEKDAY=5   # launchd: 0=Sun..6=Sat; cron uses the same 0-6 Sun-start numbering
HOUR=16
MINUTE=0
DRY_RUN=0
PLATFORM="$(uname -s)"

while [ $# -gt 0 ]; do
  case "$1" in
    --weekday) WEEKDAY="$2"; shift 2 ;;
    --hour)    HOUR="$2"; shift 2 ;;
    --minute)  MINUTE="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    --platform) PLATFORM="$2"; shift 2 ;;   # for testing: Darwin or Linux
    -h|--help)
      echo "usage: $0 [--weekday 0-6] [--hour 0-23] [--minute 0-59] [--dry-run]"
      exit 0 ;;
    *) echo "unknown flag: $1" >&2; exit 1 ;;
  esac
done

if [ ! -f "$REPO_DIR/coach.config.json" ]; then
  echo "error: run scripts/setup.sh first" >&2
  exit 1
fi

if [ "$PLATFORM" = "Darwin" ]; then
  PLIST_OUT="$HOME/Library/LaunchAgents/$LABEL.plist"
  RENDERED="$(sed \
    -e "s|@@LABEL@@|$LABEL|g" \
    -e "s|@@REPO_DIR@@|$REPO_DIR|g" \
    -e "s|@@WEEKDAY@@|$WEEKDAY|g" \
    -e "s|@@HOUR@@|$HOUR|g" \
    -e "s|@@MINUTE@@|$MINUTE|g" \
    "$REPO_DIR/scripts/launchd/com.david-kelley.career-coach.plist.template")"

  if [ "$DRY_RUN" = 1 ]; then
    echo "would write $PLIST_OUT:"
    echo "$RENDERED"
    exit 0
  fi

  mkdir -p "$HOME/Library/LaunchAgents" "$REPO_DIR/logs"
  # Unload a previous version first so changes take effect.
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  printf '%s\n' "$RENDERED" > "$PLIST_OUT"
  if ! launchctl bootstrap "gui/$(id -u)" "$PLIST_OUT" 2>/dev/null; then
    launchctl load "$PLIST_OUT"   # fallback for older macOS
  fi

  echo "Installed launchd job $LABEL (weekday=$WEEKDAY hour=$HOUR minute=$MINUTE)."
  echo "Logs: $REPO_DIR/logs/"
  echo "Trigger a test run now:  launchctl kickstart gui/\$(id -u)/$LABEL"
else
  MARKER="# career-coach weekly digest"
  CRON_LINE="$MINUTE $HOUR * * $WEEKDAY /bin/bash $REPO_DIR/scripts/run-digest.sh $MARKER"

  if [ "$DRY_RUN" = 1 ]; then
    echo "would install crontab line:"
    echo "$CRON_LINE"
    exit 0
  fi

  EXISTING="$(crontab -l 2>/dev/null || true)"
  printf '%s\n%s\n' "$(printf '%s\n' "$EXISTING" | grep -vF "$MARKER" || true)" "$CRON_LINE" \
    | sed '/^$/d' | crontab -

  echo "Installed cron job (weekday=$WEEKDAY hour=$HOUR minute=$MINUTE)."
  echo "Logs: $REPO_DIR/logs/"
  echo "Trigger a test run now:  bash $REPO_DIR/scripts/run-digest.sh"
fi
