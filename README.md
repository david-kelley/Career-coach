# Library2Libby

A personal to-read tracker that watches Libby/OverDrive e-book availability across multiple library cards and notifies you when a book is ready to borrow — with one-tap handoff into Libby.

## What it does

1. **Import books to track** — manual search-as-you-type entry, import from an Obsidian markdown to-read list, and (stretch) ISBN barcode scanning at the library.
2. **Track status** — to-read, watching, on hold, borrowed, finished.
3. **Check e-book availability** at your libraries — on demand or on a schedule.
4. **Get notified** (email + web push) when a book becomes available.
5. **Hand off to Libby** via deep link to borrow.

## Status

**Milestone 1 complete** — core tracker: passcode auth, library management, search-as-you-type across your libraries, book list with per-library availability, "check now", and Libby deep links. See [PLAN.md](PLAN.md) for the full roadmap (M2: scheduler + notifications, M3: Obsidian import, M4: PWA + barcode scan).

## Quick start

```bash
# 1. Verify the (unofficial) OverDrive API works with your library:
npm install
npm run smoke                 # defaults to library key "ebccls"

# 2. Run locally:
npm run build && npm start    # serves on http://localhost:3000

# — or on your NAS/home server —
docker compose up -d --build  # data persists in ./data
```

On first launch you'll set a passcode, then add your libraries (the key is the slug in your Libby URL: `libbyapp.com/library/`**`key`**) and start adding books.

For development: `npm run dev:server` + `npm run dev:client` (Vite on :5173, proxying `/api`). To develop without hitting the real API: `npm run mock:thunder`, then start the server with `THUNDER_API_BASE=http://localhost:9876/v2`.

## Planned stack

TypeScript end-to-end: Fastify + Vite/React PWA, SQLite (Drizzle), in-process cron, web-push + email notifications. Availability data via the unofficial OverDrive "Thunder" API. Ships as a single Docker container — designed to self-host for free on a NAS or home server (Tailscale for remote access + HTTPS), with cheap cloud hosting as an alternative.
