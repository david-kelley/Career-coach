import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, asc, desc } from 'drizzle-orm';
import type { Db } from './db/index.js';
import {
  books,
  bookLibraryState,
  libraries,
  settings as settingsTable,
  pushSubscriptions,
  notifications,
} from './db/schema.js';
import {
  SESSION_COOKIE,
  createSession,
  destroySession,
  getSettings,
  hashPasscode,
  verifyPasscode,
} from './auth.js';
import { getLibrary, ThunderError, libbyTitleUrl, libbyShareUrl, libbySearchUrl } from './lib/thunder.js';
import { searchAllLibraries } from './lib/search.js';
import { runAvailabilityCheck } from './jobs/check-availability.js';
import { emailConfigured, ensureVapidKeys, sendTestNotification } from './lib/notify.js';

const BOOK_STATUSES = ['to_read', 'watching', 'on_hold', 'borrowed', 'finished', 'archived'] as const;

function setSessionCookie(reply: any, token: string, expiresAt: number) {
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    expires: new Date(expiresAt),
  });
}

export function registerRoutes(app: FastifyInstance, db: Db, onSettingsChanged?: () => void) {
  // ---- auth ----
  app.get('/api/auth/status', async (req) => {
    const s = getSettings(db);
    return { needsSetup: !s.passcodeHash, authed: (req as any).authed === true };
  });

  app.post('/api/auth/setup', async (req, reply) => {
    const s = getSettings(db);
    if (s.passcodeHash) return reply.code(409).send({ error: 'Passcode already set' });
    const body = z.object({ passcode: z.string().min(4) }).parse(req.body);
    db.update(settingsTable)
      .set({ passcodeHash: hashPasscode(body.passcode) })
      .where(eq(settingsTable.id, 1))
      .run();
    const session = createSession(db);
    setSessionCookie(reply, session.token, session.expiresAt);
    return { ok: true };
  });

  app.post('/api/auth/login', async (req, reply) => {
    const s = getSettings(db);
    const body = z.object({ passcode: z.string() }).parse(req.body);
    if (!s.passcodeHash || !verifyPasscode(body.passcode, s.passcodeHash)) {
      return reply.code(401).send({ error: 'Wrong passcode' });
    }
    const session = createSession(db);
    setSessionCookie(reply, session.token, session.expiresAt);
    return { ok: true };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    destroySession(db, req.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  // ---- libraries ----
  app.get('/api/libraries', async () => {
    return db.select().from(libraries).orderBy(asc(libraries.displayOrder), asc(libraries.id)).all();
  });

  app.post('/api/libraries', async (req, reply) => {
    const body = z.object({ libbyKey: z.string().min(1).trim().toLowerCase() }).parse(req.body);
    const existing = db.select().from(libraries).where(eq(libraries.libbyKey, body.libbyKey)).get();
    if (existing) return reply.code(409).send({ error: 'Library already added' });
    let info;
    try {
      info = await getLibrary(body.libbyKey);
    } catch (err) {
      if (err instanceof ThunderError && err.status === 404) {
        return reply.code(404).send({ error: `No library found for key "${body.libbyKey}" — check the slug in your libbyapp.com URL` });
      }
      return reply.code(502).send({ error: `Could not validate library: ${(err as Error).message}` });
    }
    const inserted = db
      .insert(libraries)
      .values({ libbyKey: body.libbyKey, name: info.name, websiteId: info.websiteId, createdAt: Date.now() })
      .returning()
      .get();
    return inserted;
  });

  app.patch('/api/libraries/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const body = z.object({ isActive: z.boolean() }).parse(req.body);
    const updated = db.update(libraries).set({ isActive: body.isActive }).where(eq(libraries.id, id)).returning().get();
    if (!updated) return reply.code(404).send({ error: 'Not found' });
    return updated;
  });

  app.delete('/api/libraries/:id', async (req) => {
    const id = Number((req.params as any).id);
    db.delete(libraries).where(eq(libraries.id, id)).run();
    return { ok: true };
  });

  // ---- search (job 1a) ----
  app.get('/api/search', async (req, reply) => {
    const q = String((req.query as any).q ?? '').trim();
    if (q.length < 2) return { results: [], fallback: [], errors: [] };
    return searchAllLibraries(db, q);
  });

  // ---- books ----
  app.get('/api/books', async () => {
    const allBooks = db.select().from(books).orderBy(desc(books.createdAt)).all();
    const states = db.select().from(bookLibraryState).all();
    const libs = db.select().from(libraries).orderBy(asc(libraries.displayOrder), asc(libraries.id)).all();
    const settings = getSettings(db);
    return {
      lastCheckAt: settings.lastCheckAt,
      libraries: libs,
      books: allBooks.map((b) => ({
        ...b,
        links: bookLinks(b.overdriveTitleId, b.title, libs),
        states: states.filter((s) => s.bookId === b.id),
      })),
    };
  });

  app.post('/api/books', async (req, reply) => {
    const body = z
      .object({
        title: z.string().min(1),
        author: z.string().optional(),
        isbn13: z.string().optional(),
        overdriveTitleId: z.string().optional(),
        coverUrl: z.string().optional(),
        status: z.enum(BOOK_STATUSES).optional(),
        source: z.enum(['manual', 'obsidian', 'scan']).optional(),
      })
      .parse(req.body);
    const now = Date.now();
    if (body.overdriveTitleId) {
      const dup = db.select().from(books).where(eq(books.overdriveTitleId, body.overdriveTitleId)).get();
      if (dup) return reply.code(409).send({ error: `Already tracking "${dup.title}"` });
    }
    const inserted = db
      .insert(books)
      .values({
        title: body.title,
        author: body.author,
        isbn13: body.isbn13,
        overdriveTitleId: body.overdriveTitleId,
        coverUrl: body.coverUrl,
        status: body.status ?? 'watching',
        source: body.source ?? 'manual',
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    // Populate availability for the new book right away (best effort).
    if (inserted.overdriveTitleId) {
      try {
        await runAvailabilityCheck(db, [inserted.id]);
      } catch (err) {
        app.log.warn({ err }, 'initial availability check failed');
      }
    }
    return inserted;
  });

  app.patch('/api/books/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const body = z
      .object({ status: z.enum(BOOK_STATUSES).optional(), notes: z.string().optional() })
      .parse(req.body);
    const updated = db
      .update(books)
      .set({ ...body, updatedAt: Date.now() })
      .where(eq(books.id, id))
      .returning()
      .get();
    if (!updated) return reply.code(404).send({ error: 'Not found' });
    return updated;
  });

  app.delete('/api/books/:id', async (req) => {
    const id = Number((req.params as any).id);
    db.delete(books).where(eq(books.id, id)).run();
    return { ok: true };
  });

  // ---- availability check (job 3a) ----
  app.post('/api/check', async () => {
    return runAvailabilityCheck(db);
  });

  // ---- settings (job 3b: check frequency; job 4: notification email) ----
  app.get('/api/settings', async () => {
    const s = getSettings(db);
    const pushDevices = db.select().from(pushSubscriptions).all().length;
    return {
      checkIntervalHours: s.checkIntervalHours,
      notifyEmail: s.notifyEmail,
      lastCheckAt: s.lastCheckAt,
      emailConfigured: emailConfigured(),
      pushDevices,
    };
  });

  app.patch('/api/settings', async (req) => {
    const body = z
      .object({
        checkIntervalHours: z.number().int().min(1).max(24).optional(),
        notifyEmail: z.union([z.string().email(), z.literal('')]).optional(),
      })
      .parse(req.body);
    db.update(settingsTable)
      .set({
        ...(body.checkIntervalHours !== undefined ? { checkIntervalHours: body.checkIntervalHours } : {}),
        ...(body.notifyEmail !== undefined ? { notifyEmail: body.notifyEmail || null } : {}),
      })
      .where(eq(settingsTable.id, 1))
      .run();
    onSettingsChanged?.();
    return { ok: true };
  });

  // ---- web push (job 4) ----
  app.get('/api/push/vapid-public-key', async () => {
    return { publicKey: ensureVapidKeys(db).publicKey };
  });

  app.post('/api/push/subscribe', async (req) => {
    const body = z
      .object({
        endpoint: z.string().url(),
        keys: z.object({ p256dh: z.string(), auth: z.string() }),
      })
      .parse(req.body);
    const existing = db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, body.endpoint)).get();
    if (!existing) {
      db.insert(pushSubscriptions)
        .values({ endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth, createdAt: Date.now() })
        .run();
    }
    return { ok: true };
  });

  app.post('/api/push/unsubscribe', async (req) => {
    const body = z.object({ endpoint: z.string() }).parse(req.body);
    db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, body.endpoint)).run();
    return { ok: true };
  });

  // ---- notification log ----
  app.get('/api/notifications', async () => {
    const rows = db.select().from(notifications).orderBy(desc(notifications.sentAt)).limit(50).all();
    const allBooks = db.select().from(books).all();
    const libs = db.select().from(libraries).all();
    return rows.map((n) => ({
      ...n,
      bookTitle: allBooks.find((b) => b.id === n.bookId)?.title ?? null,
      libraryName: libs.find((l) => l.id === n.libraryId)?.name ?? null,
    }));
  });

  app.post('/api/notifications/test', async () => {
    return sendTestNotification(db);
  });
}

function bookLinks(
  overdriveTitleId: string | null,
  title: string,
  libs: { id: number; libbyKey: string }[],
) {
  return {
    share: overdriveTitleId ? libbyShareUrl(overdriveTitleId) : null,
    perLibrary: Object.fromEntries(
      libs.map((l) => [
        l.id,
        overdriveTitleId ? libbyTitleUrl(l.libbyKey, overdriveTitleId) : libbySearchUrl(l.libbyKey, title),
      ]),
    ),
  };
}
