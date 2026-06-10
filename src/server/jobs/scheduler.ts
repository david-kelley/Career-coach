import { Cron } from 'croner';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db/index.js';
import { getSettings } from '../auth.js';
import { runAvailabilityCheck } from './check-availability.js';

// Scheduled availability checks (job 3b). In-process cron — the host is
// always-on (NAS/container), so no external scheduler is needed. Frequency
// comes from settings; call refresh() after settings change.
//
// L2L_CHECK_INTERVAL_SECONDS overrides the cadence for e2e tests (also
// disables the politeness jitter).

const MAX_JITTER_MS = 5 * 60 * 1000;

export interface Scheduler {
  refresh(): void;
  stop(): void;
}

export function startScheduler(db: Db, log: FastifyBaseLogger): Scheduler {
  let job: Cron | undefined;
  let running = false;

  const overrideSeconds = Number(process.env.L2L_CHECK_INTERVAL_SECONDS ?? 0);

  async function run() {
    if (running) return; // never overlap checks
    running = true;
    try {
      if (!overrideSeconds) {
        await new Promise((r) => setTimeout(r, Math.random() * MAX_JITTER_MS));
      }
      const summary = await runAvailabilityCheck(db);
      log.info({ summary }, 'scheduled availability check finished');
    } catch (err) {
      log.error({ err }, 'scheduled availability check failed');
    } finally {
      running = false;
    }
  }

  function intervalHours(): number {
    return Math.min(24, Math.max(1, getSettings(db).checkIntervalHours));
  }

  function refresh() {
    job?.stop();
    const pattern = overrideSeconds
      ? `*/${Math.max(1, Math.min(59, overrideSeconds))} * * * * *`
      : `0 0 */${intervalHours()} * * *`;
    job = new Cron(pattern, run);
    log.info({ pattern }, 'availability check scheduled');
  }

  refresh();

  // Catch-up on boot: if the last check is older than one interval (e.g. the
  // server was down when the cron slot passed), check shortly after startup.
  const intervalMs = overrideSeconds ? overrideSeconds * 1000 : intervalHours() * 3600 * 1000;
  const lastCheckAt = getSettings(db).lastCheckAt;
  if (!lastCheckAt || Date.now() - lastCheckAt > intervalMs) {
    setTimeout(run, 5000);
  }

  return { refresh, stop: () => job?.stop() };
}
