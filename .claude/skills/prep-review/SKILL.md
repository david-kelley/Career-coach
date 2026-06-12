---
description: Build the semi-annual performance review prep document from digests, the wins log, and raw vault notes
disable-model-invocation: true
argument-hint: "[period, e.g. 2026-H1]"
allowed-tools: Read, Write, Edit, Glob, Grep, Bash(cat coach.config.json), Bash(date *)
---

Vault config: !`cat coach.config.json`
Today: !`date +%F`

Period: "$ARGUMENTS" — if empty, derive from today's date: January–June is `<year>-H1`,
July–December is `<year>-H2`. (A review held in early July covers the H1 just ended, so
if it's the first few weeks of a half and the previous half has no prep doc yet, ask
which period is meant — when in doubt, prep the half that just ended.)

# Task: build the review prep document

1. **Gather accumulated coaching material**: read every file in
   `<vaultPath>/Coach/Digests/` whose week falls in the period, plus
   `<vaultPath>/Coach/Wins.md`.
2. **Backfill from raw notes** — do not assume the digests cover the whole period
   (weekly digests may have started recently). Use Glob to list the vault's markdown
   files, and read or skim notes from the months of the period that aren't already
   represented in a digest: daily notes, meeting notes, and project notes. Pull out
   wins, impact, feedback, and growth the digests missed.
3. Write `<vaultPath>/Coach/Review Prep/<period>.md` following
   [review-prep-template.md](review-prep-template.md):
   - **Self-assessment draft** — 3–4 paragraphs in first person David can edit, honest
     and evidence-backed, not falsely modest and not inflated.
   - **Impact narratives** — the 3–5 strongest stories of the period in
     Situation → Action → Result form, each with numbers where possible and
     `[[wikilink]]` evidence.
   - **Growth areas** — framed constructively: the gap, the evidence, what he's doing
     about it.
   - **Talking points & asks** — compensation, scope, promotion case if the evidence
     supports one; be candid about whether it does.
   - **Questions for the manager conversation.**
4. Close with a short list of anything thin on evidence — the things David should
   shore up (numbers to collect, peers to ask for feedback) before the review.

Guardrails: write only inside `<vaultPath>/Coach/`. Never edit source notes. If a prep
doc for the period exists, overwrite it (it's a regenerable draft).
