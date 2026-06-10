# Library2Libby

A personal to-read tracker that watches Libby/OverDrive e-book availability across multiple library cards and notifies you when a book is ready to borrow — with one-tap handoff into Libby.

## What it does

1. **Import books to track** — manual search-as-you-type entry, import from an Obsidian markdown to-read list, and (stretch) ISBN barcode scanning at the library.
2. **Track status** — to-read, watching, on hold, borrowed, finished.
3. **Check e-book availability** at your libraries — on demand or on a schedule.
4. **Get notified** (email + web push) when a book becomes available.
5. **Hand off to Libby** via deep link to borrow.

## Status

Planning complete; implementation not yet started. See [PLAN.md](PLAN.md) for the full architecture, data model, milestones, and technical research.

## Planned stack

TypeScript end-to-end: Fastify + Vite/React PWA, SQLite (Drizzle), in-process cron, web-push + email notifications. Availability data via the unofficial OverDrive "Thunder" API. Ships as a single Docker container — designed to self-host for free on a NAS or home server (Tailscale for remote access + HTTPS), with cheap cloud hosting as an alternative.
