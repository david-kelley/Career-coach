/**
 * Self-contained e2e test for Milestone 4 (PWA + barcode scan):
 *
 *   npm run e2e:m4
 *
 * Verifies the PWA build artifacts (manifest, Workbox service worker with
 * push + offline caching, icons) and the full ISBN resolution chain:
 * Thunder identifier search → Google Books `isbn:` → Open Library.
 * (The camera itself needs a real device — the resolution pipeline doesn't.)
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';

const MOCK_PORT = 9876;
const APP_PORT = 3399;
const DATA_DIR = '/tmp/l2l-e2e-m4';
const BASE = `http://localhost:${APP_PORT}`;

let cookie = '';
const children: ChildProcess[] = [];
let failures = 0;

function assert(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
}

async function call(path: string, init?: RequestInit & { json?: unknown }): Promise<any> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(`${BASE}${path}`, {
    ...rest,
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: json !== undefined ? JSON.stringify(json) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  if (!res.ok) throw new Error(`${path} → ${res.status} ${await res.text()}`);
  return res.json();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(url: string, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await fetch(url);
      return;
    } catch {
      await sleep(300);
    }
  }
  throw new Error(`Timed out waiting for ${url}`);
}

// ---- PWA build artifacts ----
const dist = 'dist/client';
assert('manifest.webmanifest built', existsSync(`${dist}/manifest.webmanifest`));
assert('service worker built', existsSync(`${dist}/sw.js`));
assert(
  'icons present',
  existsSync(`${dist}/icons/icon-192.png`) && existsSync(`${dist}/icons/icon-512.png`),
);
if (existsSync(`${dist}/manifest.webmanifest`)) {
  const manifest = JSON.parse(readFileSync(`${dist}/manifest.webmanifest`, 'utf8'));
  assert(
    'manifest is installable (standalone + icons + start_url)',
    manifest.display === 'standalone' && manifest.icons?.length >= 2 && manifest.start_url === '/',
  );
}
if (existsSync(`${dist}/index.html`)) {
  const html = readFileSync(`${dist}/index.html`, 'utf8');
  assert(
    'index.html links manifest and apple-touch-icon',
    html.includes('manifest.webmanifest') && html.includes('apple-touch-icon'),
  );
}
if (existsSync(`${dist}/sw.js`)) {
  const sw = readFileSync(`${dist}/sw.js`, 'utf8');
  assert(
    'service worker has push handler, offline API cache, and precache',
    sw.includes('notificationclick') && sw.includes('api-cache') && sw.includes('precache'),
  );
  // The barcode fallback must not bloat startup: the zxing engine is split
  // into its own chunk (loaded only when scanning on a browser without
  // BarcodeDetector) and its wasm ships from our origin, not a CDN.
  const chunks = readdirSync(`${dist}/assets`);
  assert(
    'zxing engine split into a lazy chunk with self-hosted wasm',
    chunks.some((f) => f.startsWith('zxing_reader') && f.endsWith('.js')) &&
      chunks.some((f) => f.startsWith('zxing_reader') && f.endsWith('.wasm')),
    chunks.join(', '),
  );
}

// ---- ISBN resolution chain against the mock ----
rmSync(DATA_DIR, { recursive: true, force: true });
children.push(spawn('node', ['--import', 'tsx', 'scripts/mock-thunder.ts'], { stdio: 'ignore' }));
await waitFor(`http://localhost:${MOCK_PORT}/_sink`);
children.push(
  spawn('node', ['dist/server/index.js'], {
    stdio: 'ignore',
    env: {
      ...process.env,
      PORT: String(APP_PORT),
      DATA_DIR,
      THUNDER_API_BASE: `http://localhost:${MOCK_PORT}/v2`,
      GOOGLE_BOOKS_API_BASE: `http://localhost:${MOCK_PORT}/books/v1`,
      OPENLIBRARY_API_BASE: `http://localhost:${MOCK_PORT}`,
    },
  }),
);
await waitFor(`${BASE}/api/auth/status`);

try {
  await call('/api/auth/setup', { method: 'POST', json: { passcode: '1234' } });
  await call('/api/libraries', { method: 'POST', json: { libbyKey: 'ebccls' } });

  // 1. ISBN the catalog carries → direct Thunder hit with the OverDrive id.
  const direct = await call('/api/isbn/9780553418026');
  assert(
    'catalog ISBN resolves directly to the OverDrive title',
    direct.candidates[0]?.source === 'thunder' &&
      direct.candidates[0]?.overdriveTitleId === '4980525' &&
      direct.candidates[0]?.score === 1,
    JSON.stringify(direct.candidates[0] ?? null),
  );

  // 2. ISBN only Google Books knows → metadata + fallback candidate.
  const google = await call('/api/isbn/9780000000000');
  assert(
    'unknown-to-catalog ISBN falls back to Google Books metadata',
    google.metadata?.title === 'Some Unknown Book' && google.candidates[0]?.source === 'google',
  );

  // 3. ISBN only Open Library knows → metadata resolved there, then fuzzy-
  //    matched back into the catalog (it's Artemis, which ebccls carries).
  const openlib = await call('/api/isbn/9781111111111');
  assert(
    'Open Library fallback resolves and matches back into the catalog',
    openlib.metadata?.title === 'Artemis' &&
      openlib.metadata?.author === 'Andy Weir' &&
      openlib.candidates[0]?.overdriveTitleId === '5631056',
    JSON.stringify({ metadata: openlib.metadata, top: openlib.candidates[0] ?? null }),
  );

  // 4. Junk barcode rejected.
  const bad = await call('/api/isbn/1234567890123').catch((e) => String(e));
  assert('non-book barcode (no 978/979 prefix) is rejected', String(bad).includes('400'));

  // 5. Scan-sourced add works end to end.
  await call('/api/books', {
    method: 'POST',
    json: {
      title: direct.candidates[0].title,
      author: direct.candidates[0].author,
      isbn13: '9780553418026',
      overdriveTitleId: direct.candidates[0].overdriveTitleId,
      source: 'scan',
    },
  });
  const books = await call('/api/books');
  assert(
    'scanned book tracked with source=scan and availability snapshot',
    books.books[0]?.source === 'scan' && books.books[0]?.states.length === 1,
  );
} catch (err) {
  console.error('❌ e2e run failed:', err);
  failures++;
}

console.log(failures === 0 ? '\n✅ M4 e2e: all assertions passed' : `\n❌ M4 e2e: ${failures} failure(s)`);
for (const c of children) c.kill();
rmSync(DATA_DIR, { recursive: true, force: true });
process.exit(failures === 0 ? 0 : 1);
