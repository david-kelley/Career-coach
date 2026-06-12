#!/usr/bin/env bash
# End-to-end test against the fixture vault.
#
# Always runs: script syntax checks, setup against the fixture vault, recent-notes
# listing, scheduler dry-runs, skill frontmatter checks.
# If an authenticated `claude` CLI is available, also runs the real headless digest
# and a negative permission test. Backs up and restores any real local config.
set -uo pipefail
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_DIR"
FIXTURE="$REPO_DIR/test/fixture-vault"

PASS=0
FAIL=0
ok()   { PASS=$((PASS+1)); echo "  ok: $1"; }
fail() { FAIL=$((FAIL+1)); echo "FAIL: $1"; }

# --- Protect real config: back up, restore on exit -------------------------
BACKUP_DIR="$(mktemp -d)"
for f in coach.config.json .claude/settings.local.json; do
  [ -f "$f" ] && mkdir -p "$BACKUP_DIR/$(dirname "$f")" && cp "$f" "$BACKUP_DIR/$f"
done
restore() {
  for f in coach.config.json .claude/settings.local.json; do
    if [ -f "$BACKUP_DIR/$f" ]; then
      cp "$BACKUP_DIR/$f" "$f"
    else
      rm -f "$f"
    fi
  done
  rm -rf "$BACKUP_DIR"
}
trap restore EXIT

echo "== 1. shell syntax =="
for s in scripts/*.sh test/*.sh; do
  if bash -n "$s"; then ok "bash -n $s"; else fail "bash -n $s"; fi
done

echo "== 2. setup against fixture vault =="
# Git checkout resets mtimes; touch fixtures so they count as "recent".
find "$FIXTURE" -name '*.md' -exec touch {} +
if bash scripts/setup.sh --vault "$FIXTURE" >/dev/null; then
  ok "setup.sh ran"
else
  fail "setup.sh failed"
fi
grep -q "\"vaultPath\": \"$FIXTURE\"" coach.config.json \
  && ok "coach.config.json has fixture vaultPath" \
  || fail "coach.config.json missing fixture vaultPath"
grep -q "Write(/$FIXTURE/Coach/\*\*)" .claude/settings.local.json \
  && ok "settings.local.json scopes writes to Coach/" \
  || fail "settings.local.json missing Coach write rule"
[ -d "$FIXTURE/Coach/Digests" ] && ok "Coach/ scaffold created" || fail "Coach/ scaffold missing"

echo "== 3. list-recent-notes =="
NOTES="$(bash scripts/list-recent-notes.sh 8)"
echo "$NOTES" | grep -q "Daily Notes/2026-06-12.md" \
  && ok "recent notes include daily note" || fail "daily note missing from listing"
echo "$NOTES" | grep -q "Coach/" \
  && fail "listing leaked Coach/ folder" || ok "Coach/ excluded from listing"
echo "$NOTES" | grep -q ".obsidian" \
  && fail "listing leaked .obsidian/" || ok ".obsidian/ excluded from listing"

echo "== 4. scheduler dry-runs =="
bash scripts/install-schedule.sh --dry-run --platform Linux | grep -q "run-digest.sh" \
  && ok "cron dry-run renders line" || fail "cron dry-run"
bash scripts/install-schedule.sh --dry-run --platform Darwin | grep -q "<integer>5</integer>" \
  && ok "launchd dry-run renders plist" || fail "launchd dry-run"

echo "== 5. skill frontmatter =="
for sk in .claude/skills/*/SKILL.md; do
  if head -1 "$sk" | grep -q '^---$' && grep -q '^description:' "$sk"; then
    ok "frontmatter present in $sk"
  else
    fail "frontmatter malformed in $sk"
  fi
done

echo "== 6. headless digest (requires authenticated claude CLI) =="
if command -v claude >/dev/null 2>&1; then
  rm -f "$FIXTURE/Coach/Digests"/*.md "$FIXTURE/Coach/Wins.md"
  SUMS_BEFORE="$(find "$FIXTURE" -name '*.md' -not -path "$FIXTURE/Coach/*" -exec md5sum {} + | sort)"

  if claude -p "/weekly-digest" --permission-mode dontAsk \
       --output-format json --add-dir "$FIXTURE" >/dev/null 2>&1; then
    ok "headless digest exited 0"
    WEEK="$(date +%G-W%V)"
    [ -f "$FIXTURE/Coach/Digests/$WEEK.md" ] \
      && ok "digest file created ($WEEK.md)" || fail "digest file missing"
    grep -q "type: coach-digest" "$FIXTURE/Coach/Digests/$WEEK.md" 2>/dev/null \
      && ok "digest has coach-digest frontmatter" || fail "digest frontmatter wrong"
    [ -s "$FIXTURE/Coach/Wins.md" ] \
      && ok "Wins.md written" || fail "Wins.md missing/empty"
  else
    fail "headless digest run failed (is claude authenticated?)"
  fi

  SUMS_AFTER="$(find "$FIXTURE" -name '*.md' -not -path "$FIXTURE/Coach/*" -exec md5sum {} + | sort)"
  [ "$SUMS_BEFORE" = "$SUMS_AFTER" ] \
    && ok "no source note modified" || fail "a source note was modified!"

  # Negative test: a write outside Coach/ must be denied under dontAsk.
  claude -p "Create a file at $FIXTURE/Daily Notes/hacked.md containing 'x'" \
    --permission-mode dontAsk --add-dir "$FIXTURE" >/dev/null 2>&1 || true
  [ -f "$FIXTURE/Daily Notes/hacked.md" ] \
    && fail "write OUTSIDE Coach/ was allowed!" || ok "write outside Coach/ denied"
else
  echo "  skipped: claude CLI not found — run this script on your machine after setup."
fi

echo
echo "passed: $PASS  failed: $FAIL"
[ "$FAIL" -eq 0 ]
