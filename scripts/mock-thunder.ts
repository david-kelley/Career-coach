/**
 * Local mock of the Thunder API for offline/e2e development:
 *
 *   npm run mock:thunder                      # serves on :9876
 *   THUNDER_API_BASE=http://localhost:9876/v2 npm run dev:server
 *
 * Serves two fake libraries ("ebccls", "testlib") with a small catalog whose
 * availability flips on every availability call — handy for testing
 * unavailable→available transitions (M2 notifications).
 */
import Fastify from 'fastify';
import { readFileSync } from 'node:fs';

const CATALOG = [
  { id: '9577258', title: 'Project Hail Mary', firstCreatorName: 'Andy Weir', available: true, isbn: '9780593135204' },
  { id: '4980525', title: 'The Martian', firstCreatorName: 'Andy Weir', available: false, isbn: '9780553418026' },
  { id: '5631056', title: 'Artemis', firstCreatorName: 'Andy Weir', available: false, isbn: '9780553448122' },
];
const LIBRARIES: Record<string, { name: string; websiteId: number }> = {
  ebccls: { name: 'East Brunswick Public Library (mock)', websiteId: 1234 },
  testlib: { name: 'Test Library (mock)', websiteId: 5678 },
};

let flip = false;

const app = Fastify();

// web-push delivers an encrypted binary body; accept any content type.
app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) =>
  done(null, body),
);

app.get('/v2/libraries/:key', async (req, reply) => {
  const lib = LIBRARIES[(req.params as any).key];
  if (!lib) return reply.code(404).send({ error: 'not found' });
  return { ...lib, status: 'live' };
});

app.get('/v2/libraries/:key/media', async (req, reply) => {
  if (!LIBRARIES[(req.params as any).key]) return reply.code(404).send({ error: 'not found' });
  const q = String((req.query as any).query ?? '').toLowerCase();
  const items = CATALOG.filter(
    (b) => b.title.toLowerCase().includes(q) || b.firstCreatorName.toLowerCase().includes(q) || b.isbn === q,
  ).map(toMediaItem);
  return { items };
});

app.post('/v2/libraries/:key/media/availability', async (req, reply) => {
  if (!LIBRARIES[(req.params as any).key]) return reply.code(404).send({ error: 'not found' });
  flip = !flip;
  const { ids } = req.body as { ids: string[] };
  const items = CATALOG.filter((b) => ids.includes(b.id)).map((b) => ({
    id: b.id,
    isAvailable: b.available || flip,
    isHoldable: true,
    ownedCopies: 4,
    availableCopies: b.available || flip ? 1 : 0,
    holdsCount: 12,
    estimatedWaitDays: b.available || flip ? 0 : 35,
  }));
  return { items };
});

// ---- fake Google Books (metadata fallback for the importer) ----

app.get('/books/v1/volumes', async (req) => {
  const q = String((req.query as any).q ?? '').toLowerCase();
  if (!q.includes('unknown') && q !== 'isbn:9780000000000') return { items: [] };
  return {
    items: [
      {
        volumeInfo: {
          title: 'Some Unknown Book',
          authors: ['Nobody Real'],
          industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780000000000' }],
          imageLinks: { thumbnail: 'http://example.com/unknown.jpg' },
        },
      },
    ],
  };
});

// ---- fake Open Library (second ISBN metadata fallback) ----

app.get('/isbn/:isbn.json', async (req, reply) => {
  if ((req.params as any).isbn !== '9781111111111') return reply.code(404).send({ error: 'not found' });
  return { title: 'Artemis', authors: [{ key: '/authors/OL1A' }] };
});

app.get('/authors/OL1A.json', async () => ({ name: 'Andy Weir' }));

// ---- notification sinks (for M2 e2e): fake Resend + fake push service ----

const emailSink: unknown[] = [];
let pushCount = 0;

app.post('/emails', async (req) => {
  emailSink.push(req.body);
  return { id: `mock-email-${emailSink.length}` };
});

app.post('/push-sink', async (req, reply) => {
  pushCount++;
  return reply.code(201).send();
});

app.get('/_sink', async () => ({ emails: emailSink, pushCount }));

function toMediaItem(b: (typeof CATALOG)[number]) {
  return {
    id: b.id,
    title: b.title,
    firstCreatorName: b.firstCreatorName,
    isAvailable: b.available,
    isHoldable: true,
    ownedCopies: 4,
    availableCopies: b.available ? 1 : 0,
    holdsCount: 12,
    estimatedWaitDays: b.available ? 0 : 35,
    covers: { cover150Wide: { href: 'https://example.com/cover.jpg' } },
    formats: [{ identifiers: [{ type: 'ISBN', value: b.isbn }] }],
  };
}

await app.listen({ port: 9876, host: '127.0.0.1' });
console.log('Mock Thunder API on http://localhost:9876/v2 (libraries: ebccls, testlib)');

// web-push only delivers over TLS, so the push sink needs an HTTPS listener.
// Enabled when the e2e runner provides a self-signed cert.
if (process.env.MOCK_TLS_KEY_FILE && process.env.MOCK_TLS_CERT_FILE) {
  const tlsApp = Fastify({
    https: {
      key: readFileSync(process.env.MOCK_TLS_KEY_FILE),
      cert: readFileSync(process.env.MOCK_TLS_CERT_FILE),
    },
  });
  tlsApp.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) =>
    done(null, body),
  );
  tlsApp.post('/push-sink', async (_req, reply) => {
    pushCount++;
    return reply.code(201).send();
  });
  await tlsApp.listen({ port: 9877, host: '127.0.0.1' });
  console.log('Mock push service on https://localhost:9877/push-sink');
}
