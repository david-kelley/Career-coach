import webpush from 'web-push';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import { settings, pushSubscriptions, notifications } from '../db/schema.js';
import { getSettings } from '../auth.js';
import { libbyTitleUrl } from './thunder.js';

// Notification fan-out: email (Resend REST API) + web push (VAPID).
// Email is the reliability backstop; push is best-effort. Every send is
// recorded in the notifications table, which doubles as the dedupe log.

const RESEND_BASE = process.env.RESEND_API_BASE ?? 'https://api.resend.com';
const EMAIL_FROM = process.env.EMAIL_FROM ?? 'Library2Libby <onboarding@resend.dev>';

export interface AvailabilityTransition {
  bookId: number;
  bookTitle: string;
  titleId: string;
  libraryId: number;
  libraryName: string;
  libbyKey: string;
}

export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY;
}

/** VAPID keys are generated once on first use and persisted in settings. */
export function ensureVapidKeys(db: Db): { publicKey: string; privateKey: string } {
  const s = getSettings(db);
  if (s.vapidPublicKey && s.vapidPrivateKey) {
    return { publicKey: s.vapidPublicKey, privateKey: s.vapidPrivateKey };
  }
  const keys = webpush.generateVAPIDKeys();
  db.update(settings)
    .set({ vapidPublicKey: keys.publicKey, vapidPrivateKey: keys.privateKey })
    .where(eq(settings.id, 1))
    .run();
  return keys;
}

async function sendEmail(db: Db, subject: string, html: string): Promise<boolean> {
  const to = getSettings(db).notifyEmail;
  const apiKey = process.env.RESEND_API_KEY;
  if (!to || !apiKey) return false;
  const res = await fetch(`${RESEND_BASE}/emails`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: EMAIL_FROM, to, subject, html }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    console.error('Email send failed:', res.status, await res.text().catch(() => ''));
    return false;
  }
  return true;
}

/** Send a push to every registered device; prune subscriptions the push
 * service reports as gone (404/410). Returns delivered count. */
async function sendPushAll(db: Db, payload: { title: string; body: string; url?: string }): Promise<number> {
  const subs = db.select().from(pushSubscriptions).all();
  if (subs.length === 0) return 0;
  const vapid = ensureVapidKeys(db);
  const subject = getSettings(db).notifyEmail
    ? `mailto:${getSettings(db).notifyEmail}`
    : 'https://github.com/david-kelley/Library2Libby';
  let delivered = 0;
  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload),
        { vapidDetails: { subject, publicKey: vapid.publicKey, privateKey: vapid.privateKey }, TTL: 24 * 3600 },
      );
      delivered++;
    } catch (err: any) {
      if (err?.statusCode === 404 || err?.statusCode === 410) {
        db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id)).run();
      } else {
        console.error('Push send failed:', err?.statusCode ?? err);
      }
    }
  }
  return delivered;
}

function logNotification(db: Db, t: AvailabilityTransition, channel: 'email' | 'push', sentAt: number) {
  db.insert(notifications)
    .values({
      bookId: t.bookId,
      libraryId: t.libraryId,
      type: 'became_available',
      channel,
      dedupeKey: `became_available:${t.bookId}:${t.libraryId}:${sentAt}`,
      sentAt,
    })
    .run();
}

/**
 * Fan out "became available" notifications for one check run: a single
 * digest email covering all transitions, plus one push per transition.
 * Dedupe is inherent — callers only pass observed unavailable→available
 * transitions, which can't refire until availability flips off and on again.
 */
export async function notifyAvailability(db: Db, transitions: AvailabilityTransition[]): Promise<void> {
  if (transitions.length === 0) return;
  const now = Date.now();

  const lines = transitions.map(
    (t) =>
      `<li><a href="${libbyTitleUrl(t.libbyKey, t.titleId)}"><b>${escapeHtml(t.bookTitle)}</b></a> at ${escapeHtml(t.libraryName)}</li>`,
  );
  const subject =
    transitions.length === 1
      ? `📚 "${transitions[0].bookTitle}" is available at ${transitions[0].libraryName}`
      : `📚 ${transitions.length} books on your list are now available`;
  const html = `<p>Ready to borrow in Libby:</p><ul>${lines.join('')}</ul><p>Tap a title to open it in Libby.</p>`;

  const emailSent = await sendEmail(db, subject, html);
  if (emailSent) for (const t of transitions) logNotification(db, t, 'email', now);

  for (const t of transitions) {
    const delivered = await sendPushAll(db, {
      title: `"${t.bookTitle}" is available!`,
      body: `Ready to borrow at ${t.libraryName} — tap to open in Libby.`,
      url: libbyTitleUrl(t.libbyKey, t.titleId),
    });
    if (delivered > 0) logNotification(db, t, 'push', now);
  }
}

/** Settings-screen test button: verify both channels reach the user. */
export async function sendTestNotification(db: Db): Promise<{ email: boolean; pushDevices: number }> {
  const email = await sendEmail(
    db,
    '📚 Library2Libby test notification',
    '<p>Notifications are working. You\'ll get one of these when a book on your list becomes available.</p>',
  );
  const pushDevices = await sendPushAll(db, {
    title: 'Library2Libby test',
    body: 'Notifications are working on this device.',
    url: '/',
  });
  return { email, pushDevices };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
