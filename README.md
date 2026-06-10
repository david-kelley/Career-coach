# Library2Libby

A personal to-read tracker that watches Libby/OverDrive e-book availability across multiple library cards and notifies you when a book is ready to borrow — with one-tap handoff into Libby.

## What it does

1. **Import books to track** — manual search-as-you-type entry, import from an Obsidian markdown to-read list, and (stretch) ISBN barcode scanning at the library.
2. **Track status** — to-read, watching, on hold, borrowed, finished.
3. **Check e-book availability** at your libraries — on demand or on a schedule.
4. **Get notified** (email + web push) when a book becomes available.
5. **Hand off to Libby** via deep link to borrow.

## Status

**Milestones 1–3 complete** — core tracker (passcode auth, library management, search-as-you-type, per-library availability, Libby deep links), scheduled checks + notifications (email/web push, exactly-once on availability flips), and the Obsidian import: paste or upload your to-read list, confirm each fuzzy match (nothing auto-adds), track unmatched books as-is and let scheduled checks attach them to the catalog when they appear. See [PLAN.md](PLAN.md) for the roadmap (next — M4: PWA install + barcode scan).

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

### Notifications

- **Email:** set `RESEND_API_KEY` (free [resend.com](https://resend.com) account) in the container's environment, then enter your address under Settings. Optional: `EMAIL_FROM` to send from your own verified domain.
- **Push:** open Settings → "Enable on this device" (needs HTTPS — e.g. Tailscale on your NAS). VAPID keys are generated automatically on first run.
- Check frequency is set in Settings (default every 6 hours); "Send test notification" verifies both channels.

### Development

`npm run dev:server` + `npm run dev:client` (Vite on :5173, proxying `/api`). To develop without hitting the real API: `npm run mock:thunder`, then start the server with `THUNDER_API_BASE=http://localhost:9876/v2`. Self-contained tests against the mock: `npm run e2e:m2` (scheduler/notifications) and `npm run e2e:m3` (Obsidian import).

## Planned stack

TypeScript end-to-end: Fastify + Vite/React PWA, SQLite (Drizzle), in-process cron, web-push + email notifications. Availability data via the unofficial OverDrive "Thunder" API. Ships as a single Docker container — designed to self-host for free on a NAS or home server (Tailscale for remote access + HTTPS), with cheap cloud hosting as an alternative.
