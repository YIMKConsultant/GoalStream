import { rapidApiService } from './rapidApi.js';
import { mailConfigured, sendMail } from './mail/mailer.js';
import * as crashes from './db/crashes.js';

/**
 * Watches what breaks on match day and emails ALERT_EMAIL (comma-separated)
 * when something goes wrong, and again when it recovers:
 *
 *   feed     the fixtures feed reports an upstream error, or has not been
 *            refreshed for FEED_STALE_MINUTES (default 30), for 5 minutes in a row
 *   errors   more than ALERT_5XX_PERCENT (default 2) % of API answers in the
 *            last 5 minutes were 5xx, with at least 50 requests in that window
 *   crashes  more than ALERT_CRASHES_PER_HOUR (default 20) app crash reports
 *            in the last hour
 *
 * Without ALERT_EMAIL (or without SMTP) the alerts only go to the log.
 * Checked every minute; each incident is emailed once, plus once resolved.
 */

const WINDOW_MS = 5 * 60_000;
let windowStart = Date.now();
let total = 0;
let errors = 0;
let lastWindow = { total: 0, errors: 0 };

/** Called for every finished /api response (server.ts). */
export function recordResponse(status: number) {
  const now = Date.now();
  if (now - windowStart >= WINDOW_MS) {
    lastWindow = { total, errors };
    windowStart = now;
    total = 0;
    errors = 0;
  }
  total += 1;
  if (status >= 500) errors += 1;
}

const num = (key: string, dflt: number) => {
  const n = Number(process.env[key]);
  return Number.isFinite(n) && n > 0 ? n : dflt;
};

type Check = 'feed' | 'errors' | 'crashes';
const openSince = new Map<Check, number>();
const failingSince = new Map<Check, number>();

const esc = (s: string) => s.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'));

async function alert(subject: string, text: string) {
  console.warn(`[Monitor] ${subject} — ${text}`);
  const to = (process.env.ALERT_EMAIL ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!to.length || !mailConfigured()) return;
  for (const addr of to) {
    await sendMail({ to: addr, subject: `[GoalStream] ${subject}`, text, html: `<pre style="font:14px/1.5 monospace;white-space:pre-wrap">${esc(text)}</pre>` })
      .catch((e) => console.warn('[Monitor] Alert email failed:', e.message));
  }
}

/** Alerts after `graceMs` of failing, and once more on recovery. */
async function evaluate(check: Check, failing: boolean, detail: string, graceMs: number) {
  const now = Date.now();
  if (failing) {
    if (!failingSince.has(check)) failingSince.set(check, now);
    if (!openSince.has(check) && now - failingSince.get(check)! >= graceMs) {
      openSince.set(check, now);
      await alert(`ALERT: ${check}`, detail);
    }
    return;
  }
  failingSince.delete(check);
  const since = openSince.get(check);
  if (since) {
    openSince.delete(check);
    await alert(`RESOLVED: ${check}`, `Back to normal after ${Math.max(1, Math.round((now - since) / 60_000))} min.`);
  }
}

export async function runChecks() {
  const status = await rapidApiService.getStatus();
  const staleMin = num('FEED_STALE_MINUTES', 30);
  const age = status.feedUpdatedAt ? (Date.now() - Date.parse(status.feedUpdatedAt)) / 60_000 : Infinity;
  await evaluate('feed', Boolean(status.upstreamError) || age > staleMin,
    `Fixtures feed: ${status.upstreamError ?? `not refreshed for ${Number.isFinite(age) ? Math.round(age) : 'ever'} min (limit ${staleMin})`}.\n`
      + 'Visitors see the last saved scores with their "updated" time. Check Admin → Settings → RapidAPI.',
    5 * 60_000);

  const pct = num('ALERT_5XX_PERCENT', 2);
  const rate = lastWindow.total ? (lastWindow.errors / lastWindow.total) * 100 : 0;
  await evaluate('errors', lastWindow.total >= 50 && rate > pct,
    `${lastWindow.errors} of ${lastWindow.total} API answers in the last 5 minutes were server errors (${rate.toFixed(1)} %, limit ${pct} %). See the server log.`,
    0);

  const maxCrashes = num('ALERT_CRASHES_PER_HOUR', 20);
  const n = await crashes.countSince(60).catch(() => 0);
  await evaluate('crashes', n > maxCrashes,
    `${n} crash reports in the last hour (limit ${maxCrashes}). See Admin → Activity → Crashes.`,
    0);
}

export function start() {
  const tick = () => { runChecks().catch((e) => console.warn('[Monitor] Check failed:', e.message)); };
  setInterval(tick, 60_000).unref();
  const purge = () => { crashes.purge().catch(() => {}); };
  setInterval(purge, 24 * 3600_000).unref();
  setTimeout(purge, 90_000).unref();
}
