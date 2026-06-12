---
description: Generate the weekly career digest from Obsidian notes modified in the last week
disable-model-invocation: true
argument-hint: "[days-back, default 8]"
allowed-tools: Read, Write, Edit, Glob, Bash(bash scripts/list-recent-notes.sh *), Bash(cat coach.config.json), Bash(date *)
---

Vault config: !`cat coach.config.json`
Today: !`date +%F`
Current ISO week: !`date +%G-W%V`

Notes modified in the last 8 days (modified-date, path relative to vault root):
!`bash scripts/list-recent-notes.sh 8`

Days-back override: "$ARGUMENTS" — if this is a number other than 8 (or empty meaning
default 8), run `bash scripts/list-recent-notes.sh <days>` yourself and use that list
instead of the one above.

# Task: write this week's career digest

1. Read every note in the list above (paths are relative to `vaultPath`). Skim for:
   - **Wins**: shipped work, problems solved, decisions driven, people helped — with
     concrete evidence and numbers where available.
   - **Blockers & risks**: things slowing David down or threatening commitments.
   - **Growth & feedback**: feedback received, new skills exercised, stretch moments,
     mistakes worth learning from.
   - **Themes**: patterns worth naming across the week.
2. Write the digest to `<vaultPath>/Coach/Digests/<ISO week>.md` following the structure
   in [digest-template.md](digest-template.md). If a digest for this week already
   exists, overwrite it.
3. Update the running wins log `<vaultPath>/Coach/Wins.md`:
   - Read it first (create it with `type: coach-wins` frontmatter if missing).
   - For each durable, non-trivial win from this week, prepend a
     `## YYYY-MM-DD — <short title>` section with **What / Impact / Evidence /
     Skills demonstrated** lines. Evidence cites source notes as `[[wikilinks]]`.
   - Skip wins whose date + title already appear (re-runs must not duplicate).
4. End the digest's **Coach's note** section with one short, direct coaching
   observation: the single most useful thing David should notice or do next week.

Guardrails: write only inside `<vaultPath>/Coach/`. Never edit source notes. If the
notes list is empty, still write the digest, say so plainly, and note that a quiet
week of notes usually means under-capturing, not no impact.
