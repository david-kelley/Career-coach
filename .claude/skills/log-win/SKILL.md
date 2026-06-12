---
description: Quickly log a career win to the vault wins log (Coach/Wins.md)
argument-hint: "[what happened]"
allowed-tools: Read, Write, Edit, Bash(cat coach.config.json), Bash(date *)
---

Vault config: !`cat coach.config.json`
Today: !`date +%F`

The win to log: $ARGUMENTS

1. If the description is vague about impact or scope, ask one or two short follow-up
   questions (who benefited? any numbers?) before writing — but don't interrogate; a
   quick capture beats a perfect one. (When invoked non-interactively, write with what
   you have and mark gaps with `*(quantify later)*`.)
2. Read `<vaultPath>/Coach/Wins.md` (create it with `type: coach-wins` frontmatter if
   missing). If today's date + a matching title already exist, update that entry
   instead of duplicating.
3. Prepend (newest first) a section:

   ```markdown
   ## <YYYY-MM-DD> — <short title>
   - **What:** ...
   - **Impact:** ...
   - **Evidence:** [[wikilinks]] or links, if any
   - **Skills demonstrated:** ...
   ```

4. Confirm in one line what was logged.

Guardrail: write only `<vaultPath>/Coach/Wins.md`. Never edit source notes.
