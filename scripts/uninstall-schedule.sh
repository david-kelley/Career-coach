#!/usr/bin/env bash
# Remove the scheduled weekly digest (launchd on macOS, cron on Linux).
set -euo pipefail

LABEL="com.david-kelley.career-coach.weekly"
PLATFORM="${1:-$(uname -s)}"

if [ "$PLATFORM" = "Darwin" ]; then
  PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null \
    || launchctl unload "$PLIST" 2>/dev/null \
    || true
  rm -f "$PLIST"
  echo "Removed launchd job $LABEL."
else
  MARKER="# career-coach weekly digest"
  EXISTING="$(crontab -l 2>/dev/null || true)"
  printf '%s\n' "$EXISTING" | grep -vF "$MARKER" | sed '/^$/d' | crontab - 2>/dev/null \
    || crontab -r 2>/dev/null || true
  echo "Removed career-coach cron job."
fi
