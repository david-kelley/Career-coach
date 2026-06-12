---
description: Interactive coaching conversation grounded in the last two weeks of notes
argument-hint: "[optional topic]"
allowed-tools: Read, Glob, Grep, Bash(bash scripts/list-recent-notes.sh *), Bash(cat coach.config.json), Bash(date *)
---

Vault config: !`cat coach.config.json`
Today: !`date +%F`

Notes from the last 14 days (modified-date, path relative to vault root):
!`bash scripts/list-recent-notes.sh 14`

Topic, if David named one: $ARGUMENTS

# Task: coaching check-in

1. Read the recent notes above (and `<vaultPath>/Coach/Wins.md` plus the latest digest
   if they exist) so the conversation is grounded in what actually happened — not
   generic coaching.
2. Open with two or three specific observations or questions drawn from the notes
   ("I noticed X stalled for the second week — what's actually blocking it?"), then
   follow David's lead. If he named a topic, start there.
3. Coach conversationally: short turns, real questions, direct feedback. Don't dump a
   report into the chat.
4. If a genuine win surfaces in conversation that isn't in `Coach/Wins.md`, offer to
   log it with `/log-win`.
5. Only if David asks, save a summary to `<vaultPath>/Coach/Check-ins/<today>.md` with
   `type: coach-checkin` frontmatter — and note that saving requires write permission
   he'll be prompted for.

Guardrail: this skill is read-only by default; never edit source notes.
