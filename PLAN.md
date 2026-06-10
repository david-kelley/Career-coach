# Library2Libby — Project Plan

## Context

Library2Libby is a personal app: a to-read tracker that watches Libby/OverDrive e-book availability across the owner's multiple library cards and notifies him when a book is ready to borrow, with one-tap handoff into Libby.

### Jobs to be done
1. **Importing books for tracking** — (a) manual entry with search-as-you-type lookup, (b) import of a to-read list from an Obsidian markdown file, (c) stretch: ISBN barcode scanning at the library.
2. **Managing the status** of books on the list.
3. **Checking library e-book availability** — (a) manual "check now" button, (b) scheduled checks with a configurable frequency.
4. **Notifications** when books become available (stretch: when borrowed books will expire).
5. **Handoff to Libby** to borrow/download.

### Confirmed scope decisions
- Web app / PWA, mobile-first; single user (passcode auth, no accounts)
- Multiple library cards — check several systems, show best availability
- E-books only (no audiobooks)
- Notifications: email + web push
- To-read list import source: an Obsidian markdown file
- TypeScript end-to-end; hosting: self-hosted on the user's NAS via Docker ($0/mo), with cloud (Fly.io class) as fallback
- Job 5 is a **deep-link handoff** to Libby, not direct download (DRM makes download infeasible)

## Key technical findings (verified via current open-source usage)

**Unofficial OverDrive "Thunder" API** — no auth needed; identify as the Libby web client (`x-client-id=dewey`):
- Search a library's catalog: `GET https://thunder.api.overdrive.com/v2/libraries/{libraryKey}/media?query=...&format=ebook-overdrive,...` (also supports `title=`/`creator=`). Returns title id, author, ISBNs, cover, inline availability.
- **Batch availability:** `POST .../v2/libraries/{libraryKey}/media/availability` with `{"ids":[...]}` → `isAvailable`, `holdsCount`, `estimatedWaitDays`, `ownedCopies`, etc. **One request per library per check, regardless of list size.**
- Library identity: the "advantage key" slug visible in `https://libbyapp.com/library/{key}` (e.g. `lapl`). Validate via `GET /v2/libraries/{key}`. OverDrive title ids are **global across libraries** — one id checked against N libraries.
- Deep links: `https://libbyapp.com/library/{key}/everything/page-1/{titleId}` (title page with Borrow/Hold), `https://share.libbyapp.com/title/{titleId}` (library-agnostic).
- Reference implementations: ping/libby-calibre-plugin, notmarek/libbydl, cloin/libbrary, freeeve/deep-libby.
- Risk: undocumented, could change; no published rate limits — be polite (batching, jitter, backoff).

**Book metadata for import/manual search:** Thunder search against the user's own libraries is the *primary* lookup (it returns the exact OverDrive id we'll watch). Google Books API is the fallback for books not in any catalog; Open Library for ISBN fallback. Unresolved books stay in a "not in catalog" state and are re-searched on schedule.

**Loan-expiry notifications** (the "maybe" in job 4) require the *authenticated* Libby API (`sentry-read.svc.overdrive.com`, via a Libby setup-code clone) — treated as an explicitly optional stretch, cut first.

## Architecture

**One Node process, one deploy:**
- **Backend:** Fastify (API + serves built frontend). No Next.js/SSR — no SEO needs, and a single long-lived process makes in-process scheduling trivial.
- **Frontend:** Vite + React + TanStack Query; `vite-plugin-pwa` (Workbox) for manifest, install, offline shell, push service worker.
- **DB:** SQLite via `better-sqlite3` + Drizzle ORM (TS schema, migrations, no daemon).
- **Scheduler:** `croner` in-process cron; frequency from settings; jitter + exponential backoff.
- **Push:** `web-push` lib + VAPID keys; subscriptions in DB; SW notification deep-links into Libby.
- **Email:** Resend behind a pluggable `notifier` interface.
- **Auth:** single passcode → argon2 hash → signed httpOnly session cookie.
- **Hosting:** ships as a single Docker container (Node + SQLite volume), so it runs anywhere always-on:
  - **Self-hosted on a NAS / home server (preferred, $0/mo):** docker-compose on Synology/QNAP/Pi/old laptop. Pair with **Tailscale** for secure remote access from your phone *and* free valid HTTPS certs (`tailscale cert` / Serve) — HTTPS is required for the PWA service worker and web push. Scheduled checks run in-process, so no extra cron setup.
  - **Cloud alternative:** Fly.io shared-cpu-1x, `auto_stop_machines = false`, 1GB volume (~$3–5/mo) if a NAS isn't available.
  - Optional Litestream for off-site SQLite backup either way.
- **Barcode (stretch):** `BarcodeDetector` API with `zxing-wasm` fallback.

### Load-bearing modules to build first
- `src/server/lib/thunder.ts` — entire OverDrive client (search, batch availability, library lookup, deep-link builders); zod-parsed responses; riskiest code, integration-test first
- `src/server/db/schema.ts` — Drizzle schema
- `src/server/jobs/check-availability.ts` — scheduled checker: snapshot diff → transition detection → notification fan-out
- `src/server/lib/notify.ts` — email + push channels with dedupe
- `src/server/lib/book-match.ts` — Thunder/Google Books/Open Library lookup + fuzzy scoring (shared by manual search and Obsidian import)

### Data model (SQLite/Drizzle)
- `settings` — single row: passcode_hash, check frequency/cron, notify_email, VAPID keys, last_check_at
- `libraries` — libby_key (slug), name, display_order, is_active
- `books` — title, author, isbn13, overdrive_title_id (nullable until resolved), cover_url, **status** (`to_read | watching | on_hold | borrowed | finished | archived`), source (`manual | obsidian | scan`), notes, timestamps. Only `watching`/`on_hold` are included in scheduled checks.
- `book_library_state` — unique (book_id, library_id): in_catalog, is_available, is_holdable, copies/holds counts, estimated_wait_days, checked_at, became_available_at. Current snapshot; transitions computed by diffing old→new during a check.
- `notifications` — book, library, type (`became_available | back_in_catalog | expiring`), channel, sent_at, dedupe_key (no re-notify until availability flips off→on again)
- `push_subscriptions` — endpoint, p256dh, auth
- `import_items` — batch_id, raw_line, parsed title/author, candidates_json, status (`pending | confirmed | skipped`), book_id. Makes the import review flow resumable.

## Milestones (riskiest first; each independently shippable)

### M1 — Thunder spike + core tracker (jobs 1a, 3a, 5)
Scaffold (Fastify/Vite/Drizzle, Dockerfile + compose for NAS deploy), passcode auth, library CRUD (enter libby key, validated live), manual add with search-as-you-type across the user's libraries (Google Books fallback), book list showing per-library availability + Libby deep links, **"Check now"** button using batch availability.
**Accept:** add a real book; see live availability/wait at 2+ libraries; tap through to the exact title in Libby.

### M2 — Statuses, scheduler, notifications (jobs 2, 3b, 4)
Status lifecycle + list filters; croner job with settings-driven frequency; unavailable→available transition detection → Resend email + web push (notification opens the Libby deep link); notification log + dedupe; settings UI.
**Accept:** a watched book flipping to available produces exactly one email and one push within one check interval.

### M3 — Obsidian import (job 1b)
Paste/upload markdown → line parser (checkbox/bullet/"Title - Author" heuristics) → candidate matching via `book-match.ts` (normalized Levenshtein on title+author) → review UI to confirm/pick/skip each line → confirmed items become `watching` books; unmatched saved as "not in catalog" and re-searched on schedule. Never auto-add — every match user-confirmed.
**Accept:** import a real ~30-line to-read file; ≥80% matched with ≤1 tap each; zero unconfirmed auto-adds.

### M4 — PWA polish + barcode scan (job 1c, stretch)
Installable PWA verified on iOS (push requires installed PWA, iOS 16.4+), offline list view, camera ISBN scan → metadata lookup → Thunder resolve → add.
**Stretch (cut first):** loan-expiry notifications via authenticated sentry API.

## Risks & mitigations
- **Unofficial API breaks:** all OverDrive calls isolated in `thunder.ts` with zod validation; raw payload logged on parse failure; the notifier doubles as a "checker is failing" alert.
- **iOS push flakiness:** email is the reliable backstop; push is best-effort.
- **Fuzzy match quality:** human confirms every import match; raw lines stored for retry.
- **Rate etiquette:** batch endpoint, default 4–6h check frequency with jitter, backoff on 429/5xx, honest User-Agent.
- **Edition ambiguity:** per-library `in_catalog=false` handled in the model; book detail screen allows re-resolving the OverDrive id.

## Verification
- `thunder.ts` integration smoke test against 1–2 real library keys (search a known title, batch-check availability) — run locally and as a CI/cron canary.
- M1: manual end-to-end on a phone browser — add book → see availability → deep link lands on the title in Libby.
- M2: temporarily watch a book that's currently available-but-toggling (or stub the snapshot) to verify exactly-once email + push; check notification log.
- M3: import the user's actual Obsidian to-read file and measure match rate.
- Deploy check: container stays up on the NAS, app reachable over HTTPS from the phone (via Tailscale), scheduled job fires at the configured frequency (visible in last_check_at + logs).
