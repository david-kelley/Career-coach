# Library2Libby

A personal to-read tracker that watches Libby/OverDrive e-book availability across multiple library cards and notifies you when a book is ready to borrow — with one-tap handoff into Libby.

## What it does

1. **Import books to track** — manual search-as-you-type entry, import from an Obsidian markdown to-read list, and (stretch) ISBN barcode scanning at the library.
2. **Track status** — to-read, watching, on hold, borrowed, finished.
3. **Check e-book availability** at your libraries — on demand or on a schedule.
4. **Get notified** (email + web push) when a book becomes available.
5. **Hand off to Libby** via deep link to borrow.

## Status

**All four planned milestones are implemented** ([PLAN.md](PLAN.md)):
1. Core tracker — passcode auth, library management, search-as-you-type, per-library availability, Libby deep links
2. Scheduled checks + notifications — configurable in-process cron, email (Resend) + web push, exactly-once on unavailable→available flips, notification log
3. Obsidian import — paste/upload your to-read list, confirm each fuzzy match (nothing auto-adds), unmatched books re-resolved on schedule
4. PWA + barcode scan — installable (offline app shell and cached list view), camera ISBN scanning (native BarcodeDetector or bundled zxing-wasm) resolving through your catalogs → Google Books → Open Library

Remaining: live verification against the real OverDrive API (`npm run smoke`) and on-device checks (PWA install, push, camera) — these need a real machine/phone.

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

On first launch you'll set a passcode, then add your libraries (the key is the slug in your Libby URL: `libbyapp.com/library/`**`key`**) and start adding books — by search, camera scan (📷 in the Add tab), or importing your to-read list.

**Install as an app:** open the site in your phone browser → Share → "Add to Home Screen". On iOS this is also what enables push notifications (iOS 16.4+). Camera scanning and push both require HTTPS — Tailscale (`tailscale serve`) on the NAS is the easiest free way to get it.

### Notifications

- **Email:** set `RESEND_API_KEY` (free [resend.com](https://resend.com) account) in the container's environment, then enter your address under Settings. Optional: `EMAIL_FROM` to send from your own verified domain.
- **Push:** open Settings → "Enable on this device" (needs HTTPS — e.g. Tailscale on your NAS). VAPID keys are generated automatically on first run.
- Check frequency is set in Settings (default every 6 hours); "Send test notification" verifies both channels.

### Development

`npm run dev:server` + `npm run dev:client` (Vite on :5173, proxying `/api`). To develop without hitting the real API: `npm run mock:thunder`, then start the server with `THUNDER_API_BASE=http://localhost:9876/v2`. Self-contained tests against the mock: `npm run e2e:m2` (scheduler/notifications), `npm run e2e:m3` (Obsidian import), and `npm run e2e:m4` (PWA artifacts + ISBN resolution).

## Planned stack

TypeScript end-to-end: Fastify + Vite/React PWA, SQLite (Drizzle), in-process cron, web-push + email notifications. Availability data via the unofficial OverDrive "Thunder" API. Ships as a single Docker container — designed to self-host for free on a NAS or home server (Tailscale for remote access + HTTPS), with cheap cloud hosting as an alternative.
