/**
 * Self-contained e2e test for Milestone 3 (Obsidian import):
 *
 *   npm run e2e:m3
 *
 * Verifies: markdown parsing (checkboxes, "by", dashes, wikilinks, headings
 * skipped), candidate matching (Thunder primary, Google Books fallback),
 * confirm/track-as-is/skip, resumability, zero auto-adds, and scheduled
 * re-resolution of unmatched books.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';

const MOCK_PORT = 9876;
const APP_PORT = 3299;
const DATA_DIR = '/tmp/l2l-e2e-m3';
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
    },
  }),
);
await waitFor(`${BASE}/api/auth/status`);

const MARKDOWN = `# To Read

Some intro text I wrote that is not a list item is skipped? No — kept; the user reviews.

- [ ] Project Hail Mary - Andy Weir
- [x] **The Martian** by Andy Weir
- [[Artemis]]
- Some Unknown Book - Nobody Real
`;

try {
  await call('/api/auth/setup', { method: 'POST', json: { passcode: '1234' } });
  await call('/api/libraries', { method: 'POST', json: { libbyKey: 'ebccls' } });

  // ---- parse ----
  const batch = await call('/api/import', { method: 'POST', json: { markdown: MARKDOWN } });
  const items = await call(`/api/import/items?batchId=${batch.batchId}`);
  assert('heading and blank lines skipped, 5 lines parsed', items.length === 5, `got ${items.length}`);
  const phm = items.find((i: any) => i.parsedTitle === 'Project Hail Mary');
  const martian = items.find((i: any) => i.parsedTitle === 'The Martian');
  const artemis = items.find((i: any) => i.parsedTitle === 'Artemis');
  const unknown = items.find((i: any) => i.parsedTitle === 'Some Unknown Book');
  assert('checkbox + dash line parsed', phm?.parsedAuthor === 'Andy Weir');
  assert('bold + "by" line parsed', martian?.parsedAuthor === 'Andy Weir');
  assert('wikilink parsed as title-only', !!artemis && artemis.parsedAuthor === null);
  assert('unknown book parsed', unknown?.parsedAuthor === 'Nobody Real');

  // ---- matching: Thunder primary ----
  const phmMatch = await call(`/api/import/items/${phm.id}/match`, { method: 'POST' });
  const top = phmMatch.candidates[0];
  assert(
    'top candidate is the right Thunder title',
    top?.source === 'thunder' && top?.overdriveTitleId === '9577258' && top?.score > 0.9,
    `got ${top?.title} (${top?.source}, score ${top?.score})`,
  );

  // ---- matching: Google fallback for books not in any catalog ----
  const unknownMatch = await call(`/api/import/items/${unknown.id}/match`, { method: 'POST' });
  assert(
    'google fallback candidate when no catalog has it',
    unknownMatch.candidates[0]?.source === 'google' && unknownMatch.candidates[0]?.title === 'Some Unknown Book',
  );

  // ---- nothing auto-added before any confirmation ----
  let books = await call('/api/books');
  assert('zero books before any confirmation', books.books.length === 0);

  // ---- confirm / track-as-is / skip ----
  await call(`/api/import/items/${phm.id}/confirm`, { method: 'POST', json: { candidateIndex: 0 } });
  books = await call('/api/books');
  const added = books.books[0];
  assert(
    'confirmed book tracked with id, source obsidian, status watching',
    added?.overdriveTitleId === '9577258' && added?.source === 'obsidian' && added?.status === 'watching',
  );
  assert('confirmed book got an availability snapshot', added?.states.length === 1);

  await call(`/api/import/items/${unknown.id}/confirm`, { method: 'POST', json: { trackUnmatched: true } });
  books = await call('/api/books');
  const unmatchedBook = books.books.find((b: any) => b.title === 'Some Unknown Book');
  assert('track-as-is creates a book without an OverDrive id', !!unmatchedBook && unmatchedBook.overdriveTitleId === null);

  await call(`/api/import/items/${martian.id}/skip`, { method: 'POST' });
  const skipped = await call(`/api/import/items/${martian.id}/confirm`, {
    method: 'POST',
    json: { candidateIndex: 0 },
  }).catch((e) => String(e));
  assert('reviewed items cannot be re-confirmed', String(skipped).includes('409'));

  // ---- resumability ----
  const batches = await call('/api/import/batches');
  const b = batches.find((x: any) => x.batchId === batch.batchId);
  assert(
    'batch shows correct progress for resuming',
    b.total === 5 && b.confirmed === 2 && b.skipped === 1 && b.pending === 2,
    JSON.stringify(b),
  );

  // ---- scheduled re-resolution ----
  // "Artemis" tracked without a match; the mock catalog carries it, so a
  // check run should auto-attach its OverDrive id (score ≥ 0.85).
  await call(`/api/import/items/${artemis.id}/confirm`, { method: 'POST', json: { trackUnmatched: true } });
  await call('/api/check', { method: 'POST' });
  books = await call('/api/books');
  const resolvedArtemis = books.books.find((b: any) => b.title === 'Artemis');
  const stillUnknown = books.books.find((b: any) => b.title === 'Some Unknown Book');
  assert('unmatched book in catalog resolves on scheduled check', resolvedArtemis?.overdriveTitleId === '5631056');
  assert('book truly absent from catalogs stays unresolved', stillUnknown?.overdriveTitleId === null);
} catch (err) {
  console.error('❌ e2e run failed:', err);
  failures++;
}

console.log(failures === 0 ? '\n✅ M3 e2e: all assertions passed' : `\n❌ M3 e2e: ${failures} failure(s)`);
for (const c of children) c.kill();
rmSync(DATA_DIR, { recursive: true, force: true });
process.exit(failures === 0 ? 0 : 1);
