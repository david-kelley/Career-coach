# career-coach

A professional development coach that lives in Claude Code and works out of your
Obsidian vault. Weekly, it reads your recent notes, writes a digest of wins, blockers,
and growth moments into the vault, and keeps a running wins log — so when the
semi-annual review comes around, the evidence is already collected.

Your vault never leaves your machine: this repo holds only the coach's configuration
(skills, persona, scripts). All output is plain markdown written into a `Coach/`
folder inside the vault, where it shows up in Obsidian like any other note.

## Requirements

- [Claude Code](https://code.claude.com) CLI installed and authenticated (`claude` on PATH)
- macOS or Linux; `jq` optional (falls back to python3)
- An Obsidian vault with your work notes

## Setup

```bash
git clone git@github.com:david-kelley/career-coach.git
cd career-coach
bash scripts/setup.sh --vault ~/path/to/your/vault   # or run without --vault to be prompted
```

Setup writes two gitignored files — `coach.config.json` (the vault path) and
`.claude/settings.local.json` (grants Claude read access to the vault and **write
access only under `Coach/`**) — and creates `Coach/{Digests,Review Prep,Check-ins}`
in the vault.

Then sanity-check interactively, test headless, and schedule:

```bash
claude                          # then run: /weekly-digest
bash test/test-headless.sh      # end-to-end test against a fixture vault
bash scripts/install-schedule.sh   # weekly digest, Friday 4pm (see --help for flags)
```

`scripts/uninstall-schedule.sh` removes the schedule.

## Commands

| Command | What it does |
|---|---|
| `/weekly-digest [days]` | Reads notes modified in the last week; writes `Coach/Digests/<week>.md` and updates `Coach/Wins.md`. This is what the schedule runs. |
| `/log-win <what happened>` | Quick-captures a win into `Coach/Wins.md` with What/Impact/Evidence/Skills. |
| `/prep-review [period]` | Builds `Coach/Review Prep/<period>.md` (e.g. `2026-H1`): self-assessment draft, 3–5 impact narratives with evidence, growth areas, talking points, questions. Backfills from raw notes for months without digests. |
| `/checkin [topic]` | Interactive coaching conversation grounded in your last two weeks of notes. |

## The semi-annual flow

1. Weekly digests accumulate in `Coach/Digests/`; durable wins land in `Coach/Wins.md`.
2. During the week, `/log-win` anything notable the moment it happens.
3. In June/December, run `/prep-review 2026-H1` (etc.). It synthesizes the digests and
   wins log — and skims raw notes for the months before digests existed — into a
   review-ready prep doc.
4. Edit the prep doc in Obsidian and bring it to the review.

## Headless auth & billing

The scheduled run is `claude -p "/weekly-digest" --permission-mode dontAsk`, executed
by launchd (macOS) or cron (Linux) via `scripts/run-digest.sh`.

- **Claude subscription**: works with your existing `claude` login. Note: as of
  June 15, 2026, headless (`claude -p`) usage on subscription plans draws from a
  monthly **Agent SDK credit**, separate from interactive limits. One digest a week
  is a light load.
- **Unattended machines** (no keychain session): generate a token with
  `claude setup-token` and put `CLAUDE_CODE_OAUTH_TOKEN=...` in a gitignored `.env`
  at the repo root — `run-digest.sh` sources it.
- **API billing instead**: put `ANTHROPIC_API_KEY=...` in `.env` (pay-per-token).

Each run logs to `logs/digest-<date>.log` including exit code and cost; a failed run
leaves a `logs/LAST_RUN_FAILED` marker.

## Safety model

- The vault is added via `additionalDirectories` (read access). Write/Edit permission
  rules allow **only** `<vault>/Coach/**`; `.obsidian/` is explicitly denied.
- Headless runs use `--permission-mode dontAsk`, which fails closed: anything not
  pre-approved is denied, so an unattended run can never touch your source notes or
  hang waiting for a prompt.
- `test/test-headless.sh` includes a negative test asserting a write outside `Coach/`
  is denied.

## Troubleshooting

- **Scheduled run does nothing / `claude: command not found`**: launchd/cron start
  with a minimal PATH. `setup.sh` records the absolute claude path in
  `coach.config.json` (`claudeBin`); re-run setup if you've moved the binary.
- **Digest log shows permission denials**: `.claude/settings.local.json` is missing or
  stale — re-run `scripts/setup.sh`.
- **Where are the logs?** `logs/` in this repo, plus `logs/launchd.*.log` on macOS.
- **Test a scheduled run right now**: `bash scripts/run-digest.sh` (or on macOS,
  `launchctl kickstart gui/$(id -u)/com.david-kelley.career-coach.weekly`).
