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

const CATALOG = [
  { id: '9577258', title: 'Project Hail Mary', firstCreatorName: 'Andy Weir', available: true },
  { id: '4980525', title: 'The Martian', firstCreatorName: 'Andy Weir', available: false },
  { id: '5631056', title: 'Artemis', firstCreatorName: 'Andy Weir', available: false },
];
const LIBRARIES: Record<string, { name: string; websiteId: number }> = {
  ebccls: { name: 'East Brunswick Public Library (mock)', websiteId: 1234 },
  testlib: { name: 'Test Library (mock)', websiteId: 5678 },
};

let flip = false;

const app = Fastify();

app.get('/v2/libraries/:key', async (req, reply) => {
  const lib = LIBRARIES[(req.params as any).key];
  if (!lib) return reply.code(404).send({ error: 'not found' });
  return { ...lib, status: 'live' };
});

app.get('/v2/libraries/:key/media', async (req, reply) => {
  if (!LIBRARIES[(req.params as any).key]) return reply.code(404).send({ error: 'not found' });
  const q = String((req.query as any).query ?? '').toLowerCase();
  const items = CATALOG.filter(
    (b) => b.title.toLowerCase().includes(q) || b.firstCreatorName.toLowerCase().includes(q),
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
    formats: [{ identifiers: [{ type: 'ISBN', value: '9780593135204' }] }],
  };
}

await app.listen({ port: 9876, host: '127.0.0.1' });
console.log('Mock Thunder API on http://localhost:9876/v2 (libraries: ebccls, testlib)');
