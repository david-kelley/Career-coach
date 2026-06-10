import Fastify from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db/index.js';
import { SESSION_COOKIE, validateSession } from './auth.js';
import { registerRoutes } from './routes.js';
import { startScheduler } from './jobs/scheduler.js';

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '0.0.0.0';

async function main() {
  const db = openDb();
  const app = Fastify({ logger: true });

  await app.register(fastifyCookie);

  // Single-user passcode gate: everything under /api except auth endpoints
  // requires a valid session cookie.
  app.addHook('onRequest', async (req, reply) => {
    const authed = validateSession(db, req.cookies[SESSION_COOKIE]);
    (req as any).authed = authed;
    if (req.url.startsWith('/api/') && !req.url.startsWith('/api/auth/') && !authed) {
      return reply.code(401).send({ error: 'Not authenticated' });
    }
  });

  const scheduler = startScheduler(db, app.log);
  registerRoutes(app, db, () => scheduler.refresh());

  // In production, serve the built SPA; /api/* 404s stay JSON.
  const clientDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'client');
  if (existsSync(join(clientDir, 'index.html'))) {
    await app.register(fastifyStatic, { root: clientDir });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
      return reply.sendFile('index.html');
    });
  }

  await app.listen({ port: PORT, host: HOST });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
