/**
 * Self-contained e2e test for Milestone 2 (scheduler + notifications):
 *
 *   npm run e2e:m2
 *
 * Spawns the mock Thunder API (which also fakes Resend and a push service)
 * and the production server, then verifies:
 *   1. an unavailable→available flip produces EXACTLY ONE email and one push
 *   2. a book's first observation does NOT notify
 *   3. the in-process scheduler runs checks on its own
 *   4. settings + push subscription endpoints work
 */
import { spawn, execSync, type ChildProcess } from 'node:child_process';
import { createECDH, randomBytes } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';

const MOCK_PORT = 9876;
const APP_PORT = 3199;
const DATA_DIR = '/tmp/l2l-e2e-m2';
const BASE = `http://localhost:${APP_PORT}`;
const SINK = `http://localhost:${MOCK_PORT}/_sink`;

let cookie = '';
const children: ChildProcess[] = [];

function cleanup(code: number): never {
  for (const c of children) c.kill();
  rmSync(DATA_DIR, { recursive: true, force: true });
  process.exit(code);
}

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

// ---- boot mock + server ----
rmSync(DATA_DIR, { recursive: true, force: true });
mkdirSync(DATA_DIR, { recursive: true });

// Self-signed cert for the mock push service (web-push requires TLS).
execSync(
  `openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -keyout ${DATA_DIR}/key.pem -out ${DATA_DIR}/cert.pem -days 1 -nodes -subj "/CN=localhost" 2>/dev/null`,
);

// `node --import tsx` keeps the mock a single process so kill() is reliable.
children.push(
  spawn('node', ['--import', 'tsx', 'scripts/mock-thunder.ts'], {
    stdio: 'ignore',
    env: { ...process.env, MOCK_TLS_KEY_FILE: `${DATA_DIR}/key.pem`, MOCK_TLS_CERT_FILE: `${DATA_DIR}/cert.pem` },
  }),
);
await waitFor(`http://localhost:${MOCK_PORT}/_sink`);

children.push(
  spawn('node', ['dist/server/index.js'], {
    stdio: 'ignore',
    env: {
      ...process.env,
      PORT: String(APP_PORT),
      DATA_DIR,
      THUNDER_API_BASE: `http://localhost:${MOCK_PORT}/v2`,
      RESEND_API_BASE: `http://localhost:${MOCK_PORT}`,
      RESEND_API_KEY: 'mock-key',
      L2L_CHECK_INTERVAL_SECONDS: '3',
      // test-only: accept the mock push service's self-signed cert
      NODE_TLS_REJECT_UNAUTHORIZED: '0',
    },
  }),
);
await waitFor(`${BASE}/api/auth/status`);

try {
  // ---- setup ----
  await call('/api/auth/setup', { method: 'POST', json: { passcode: '1234' } });
  await call('/api/libraries', { method: 'POST', json: { libbyKey: 'ebccls' } });
  await call('/api/settings', { method: 'PATCH', json: { notifyEmail: 'test@example.com', checkIntervalHours: 1 } });

  // Register a fake push device: real ECDH P-256 keys so web-push can
  // encrypt, endpoint pointed at the mock's push sink.
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  await call('/api/push/subscribe', {
    method: 'POST',
    json: {
      endpoint: 'https://localhost:9877/push-sink',
      keys: { p256dh: ecdh.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') },
    },
  });
  const settings = await call('/api/settings');
  assert('push device registered', settings.pushDevices === 1);
  assert('email shows configured', settings.emailConfigured === true);

  // ---- transition flow ----
  // Mock availability flips on every availability call. "The Martian" starts
  // unavailable in the catalog.
  // Call 1 (on add): flip → available. FIRST observation: must NOT notify.
  await call('/api/books', {
    method: 'POST',
    json: { title: 'The Martian', author: 'Andy Weir', overdriveTitleId: '4980525' },
  });
  let sink = await (await fetch(SINK)).json();
  assert('first observation does not notify', sink.emails.length === 0 && sink.pushCount === 0);

  // Call 2: flip → unavailable. No transition.
  let summary = await call('/api/check', { method: 'POST' });
  assert('available→unavailable does not notify', summary.newlyAvailable === 0);

  // Call 3: flip → available. THE transition: exactly one email + one push.
  summary = await call('/api/check', { method: 'POST' });
  sink = await (await fetch(SINK)).json();
  assert('transition detected', summary.newlyAvailable === 1);
  assert('exactly one email sent', sink.emails.length === 1, `got ${sink.emails.length}`);
  assert('exactly one push sent', sink.pushCount === 1, `got ${sink.pushCount}`);
  assert(
    'email contains book title and deep link',
    JSON.stringify(sink.emails[0]).includes('The Martian') &&
      JSON.stringify(sink.emails[0]).includes('libbyapp.com/library/ebccls'),
  );

  const log = await call('/api/notifications');
  assert(
    'notification log has email + push rows',
    log.length === 2 && log.some((n: any) => n.channel === 'email') && log.some((n: any) => n.channel === 'push'),
  );

  // ---- scheduler ----
  // With L2L_CHECK_INTERVAL_SECONDS=3 the in-process cron must run on its
  // own; lastCheckAt should advance without us calling /api/check.
  const before = (await call('/api/settings')).lastCheckAt;
  await sleep(4500);
  const after = (await call('/api/settings')).lastCheckAt;
  assert('scheduler runs checks automatically', after > before, `${before} → ${after}`);

  // ---- test-notification endpoint ----
  const test = await call('/api/notifications/test', { method: 'POST' });
  assert('test notification reaches both channels', test.email === true && test.pushDevices === 1);
} catch (err) {
  console.error('❌ e2e run failed:', err);
  failures++;
}

console.log(failures === 0 ? '\n✅ M2 e2e: all assertions passed' : `\n❌ M2 e2e: ${failures} failure(s)`);
cleanup(failures === 0 ? 0 : 1);
