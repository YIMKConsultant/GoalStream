import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { exec, one, query } from './pool.js';
import { sessions } from './sessions.js';
import { purgeOtps } from './otps.js';
import { resetsAt, today } from './watch.js';
import type { Client } from './users.js';
import { dataDir } from '../secretBox.js';
import { barSql, barStarts, bucketOf, describeRange, resolutionFor, sqlTime, type Resolution, type TimeRange } from '../timeRange.js';

/**
 * Activity statistics, kept three ways:
 *
 *   raw events     sign-ins, watch grants, viewing sessions, refused plays —
 *                  each with its time, kept RETENTION_DAYS
 *   5-minute steps who was active (visitor_buckets) and the peak online
 *                  (online_buckets), kept RETENTION_DAYS — so any window
 *                  (last hour, 12 h, a custom time) is exact
 *   daily totals   one daily_stats row per day, kept for good
 *
 * Unique visitors are counted in memory (sets of IPs / user ids) and written
 * with GREATEST() / INSERT IGNORE, so a restart never lowers a number. The
 * 5-minute records hold a keyed hash of the IP or account id, never the IP.
 */

export const retentionDays = () => {
  const n = Number(process.env.RETENTION_DAYS);
  return Number.isInteger(n) && n >= 7 ? n : 90;
};

let day = today();
let web = new Set<string>();
let mobile = new Set<string>();
let signedIn = new Set<number>();
let peak = 0;
let peakAt: Date | null = null;

function rollDay() {
  const now = today();
  if (now === day) return null;
  const previous = { day, web: web.size, mobile: mobile.size, signedIn: signedIn.size, peak, peakAt };
  day = now;
  web = new Set(); mobile = new Set(); signedIn = new Set(); peak = 0; peakAt = null;
  return previous;
}

// ── 5-minute steps ──────────────────────────────────────────────────────────

type Kind = 'web' | 'mobile' | 'user';
// Step start (ms) → "kind|ip-or-user-id" → already written. Raw values stay
// in memory only; what is written is their keyed hash.
const visitorSteps = new Map<number, Map<string, boolean>>();
// Step start (ms) → most people online at once.
const onlineSteps = new Map<number, number>();
const STEP_CAP = 100_000;      // per step: these only feed counts

let visitorKey: Buffer | null = null;
/** The key for visitor hashes: data/visitor-key, made on first use. Losing it only restarts the uniques. */
function hashKey(): Buffer {
  if (visitorKey) return visitorKey;
  const file = path.join(dataDir(), 'visitor-key');
  try {
    const k = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex');
    if (k.length >= 16) return (visitorKey = k);
  } catch { /* first run */ }
  visitorKey = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, visitorKey.toString('hex'), { mode: 0o600 });
  return visitorKey;
}

/** A visitor's stored id: not reversible without data/visitor-key, the same in every step. */
export const visitorHash = (kind: Kind, value: string) =>
  crypto.createHmac('sha256', hashKey()).update(`${kind}:${value}`).digest('hex').slice(0, 16);

function markStep(now: number, kind: Kind, value: string) {
  const step = bucketOf(now);
  let seen = visitorSteps.get(step);
  if (!seen) visitorSteps.set(step, (seen = new Map()));
  const key = `${kind}|${value}`;
  if (!seen.has(key) && seen.size < STEP_CAP) seen.set(key, false);
}

/** Count a visitor for today and for this 5-minute step. Cheap; called on every API request. */
export function visit(ip: string, client: Client, userId?: number | null) {
  const prev = rollDay();
  if (prev) void flushDay(prev);
  (client === 'mobile' ? mobile : web).add(ip);
  if (userId) signedIn.add(userId);
  // Hard cap: these only feed counts.
  if (web.size > 200_000) web.clear();
  if (mobile.size > 200_000) mobile.clear();
  const now = Date.now();
  markStep(now, client === 'mobile' ? 'mobile' : 'web', ip);
  if (userId) markStep(now, 'user', String(userId));
}

/** Record the current online count; keeps the day's and the 5-minute step's peak. */
export function sampleOnline(online: number) {
  if (online > peak) { peak = online; peakAt = new Date(); }
  const step = bucketOf(Date.now());
  if (online > (onlineSteps.get(step) ?? 0)) onlineSteps.set(step, online);
}

/** Write the 5-minute steps so far. Finished steps leave memory once written. */
export async function flushSteps() {
  const current = bucketOf(Date.now());
  const rows: { step: number; kind: Kind; value: string; seen: Map<string, boolean>; key: string }[] = [];
  for (const [step, seen] of visitorSteps) {
    for (const [key, written] of seen) {
      if (written) continue;
      const bar = key.indexOf('|');
      rows.push({ step, kind: key.slice(0, bar) as Kind, value: key.slice(bar + 1), seen, key });
    }
  }
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    await exec(
      `INSERT IGNORE INTO visitor_buckets (bucket, kind, visitor) VALUES ${chunk.map(() => '(?, ?, ?)').join(', ')}`,
      chunk.flatMap((r) => [sqlTime(r.step), r.kind, visitorHash(r.kind, r.value)]),
    );
    for (const r of chunk) r.seen.set(r.key, true);
  }
  for (const step of [...visitorSteps.keys()]) if (step < current) visitorSteps.delete(step);

  const peaks = [...onlineSteps];
  if (peaks.length) {
    await exec(
      `INSERT INTO online_buckets (bucket, peak) VALUES ${peaks.map(() => '(?, ?)').join(', ')}
       ON DUPLICATE KEY UPDATE peak = GREATEST(peak, VALUES(peak))`,
      peaks.flatMap(([step, n]) => [sqlTime(step), n]),
    );
    for (const [step] of peaks) if (step < current) onlineSteps.delete(step);
  }
  if (rows.length && detailSince === null) detailSince = undefined;   // look again: there is data now
}

// When the 5-minute visitor records start (null: none yet). Found once.
let detailSince: number | null | undefined;
async function visitorDetailSince(): Promise<number | null> {
  if (detailSince === undefined || detailSince === null) {
    const r = await one<{ t: string | Date | null }>('SELECT MIN(bucket) AS t FROM visitor_buckets');
    detailSince = r?.t ? new Date(typeof r.t === 'string' ? r.t.replace(' ', 'T') + 'Z' : r.t).getTime() : null;
  }
  return detailSince;
}

/** UTC [start, end) of a reset-timezone day. Only exact for today/yesterday, which is all we roll up. */
function rangeOf(d: string): [Date, Date] {
  const endToday = new Date(resetsAt());
  const startToday = new Date(endToday.getTime() - 24 * 3600_000);
  if (d === today()) return [startToday, endToday];
  const daysBack = Math.round((new Date(today()).getTime() - new Date(d).getTime()) / (24 * 3600_000));
  return [new Date(startToday.getTime() - daysBack * 24 * 3600_000), new Date(endToday.getTime() - daysBack * 24 * 3600_000)];
}

async function flushDay(s: { day: string; web: number; mobile: number; signedIn: number; peak: number; peakAt: Date | null }) {
  const [start, end] = rangeOf(s.day);
  const [grants, ws, denials, newUsers] = await Promise.all([
    one('SELECT COUNT(*) AS n FROM watch_grants WHERE day = ?', [s.day]),
    one('SELECT COUNT(*) AS n, COALESCE(SUM(seconds_watched), 0) AS secs FROM watch_sessions WHERE started_at >= ? AND started_at < ?', [start, end]),
    one("SELECT COUNT(*) AS n FROM watch_denials WHERE day = ? AND reason = 'limit'", [s.day]),
    one('SELECT COUNT(*) AS n FROM users WHERE created_at >= ? AND created_at < ?', [start, end]),
  ]);
  await exec(
    `INSERT INTO daily_stats (day, visitors_web, visitors_mobile, signed_in_users, new_users, matches_opened,
                              watch_sessions, watch_minutes, limit_hits, peak_online, peak_online_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       visitors_web    = GREATEST(visitors_web, VALUES(visitors_web)),
       visitors_mobile = GREATEST(visitors_mobile, VALUES(visitors_mobile)),
       signed_in_users = GREATEST(signed_in_users, VALUES(signed_in_users)),
       new_users       = VALUES(new_users),
       matches_opened  = VALUES(matches_opened),
       watch_sessions  = VALUES(watch_sessions),
       watch_minutes   = VALUES(watch_minutes),
       limit_hits      = VALUES(limit_hits),
       peak_online_at  = IF(VALUES(peak_online) > peak_online, VALUES(peak_online_at), peak_online_at),
       peak_online     = GREATEST(peak_online, VALUES(peak_online))`,
    [
      s.day, s.web, s.mobile, s.signedIn, Number(newUsers?.n ?? 0), Number(grants?.n ?? 0),
      Number(ws?.n ?? 0), Math.round(Number(ws?.secs ?? 0) / 60), Number(denials?.n ?? 0), s.peak, s.peakAt,
    ],
  );
}

/** Write today's numbers so far. */
export async function flush() {
  const prev = rollDay();
  if (prev) await flushDay(prev);
  await flushDay({ day, web: web.size, mobile: mobile.size, signedIn: signedIn.size, peak, peakAt });
}

/** Delete raw activity older than RETENTION_DAYS (daily_stats is kept). */
export async function purge() {
  const days = retentionDays();
  await exec('DELETE FROM watch_grants   WHERE day < CURRENT_DATE - INTERVAL ? DAY', [days]);
  await exec('DELETE FROM watch_denials  WHERE day < CURRENT_DATE - INTERVAL ? DAY', [days]);
  await exec('DELETE FROM watch_sessions WHERE started_at < UTC_TIMESTAMP() - INTERVAL ? DAY', [days]);
  await exec('DELETE FROM auth_events    WHERE created_at < UTC_TIMESTAMP() - INTERVAL ? DAY', [days]);
  await exec('DELETE FROM visitor_buckets WHERE bucket < UTC_TIMESTAMP() - INTERVAL ? DAY', [days]);
  await exec('DELETE FROM online_buckets  WHERE bucket < UTC_TIMESTAMP() - INTERVAL ? DAY', [days]);
  detailSince = undefined;
  await exec('DELETE FROM admin_audit_log WHERE created_at < UTC_TIMESTAMP() - INTERVAL ? DAY', [Math.max(days, 365)]);
  await sessions.purge();
  await purgeOtps();
}

/** Start the background jobs: 5-minute steps every minute, daily totals every 5 min, purge once a day. */
export function startJobs(onlineNow: () => number) {
  const safe = (fn: () => Promise<void>, what: string) => () => fn().catch((e) => console.warn(`[Stats] ${what} failed:`, e.message));
  setInterval(() => sampleOnline(onlineNow()), 30_000).unref();
  setInterval(safe(flushSteps, 'step flush'), 60_000).unref();
  setInterval(safe(flush, 'flush'), 5 * 60_000).unref();
  setInterval(safe(purge, 'purge'), 24 * 3600_000).unref();
  setTimeout(safe(purge, 'purge'), 60_000).unref();
}

// ── Reading (admin analytics) ───────────────────────────────────────────────

const DAY_MS = 86_400_000;
const n = (v: unknown) => Number(v ?? 0);
const dayKey = (d: unknown) => (typeof d === 'string' ? d.slice(0, 10) : new Date(d as Date).toISOString().slice(0, 10));

export interface ActivityBar {
  t: string;
  visitors_web: number; visitors_mobile: number; signed_in_users: number; peak_online: number;
  new_users: number; matches_opened: number; watch_sessions: number; watch_minutes: number; limit_hits: number;
}

/**
 * Everything the Activity page shows for one window: a bar per step, the
 * window's totals, the most watched matches and who hit their limit.
 *
 * Visitors (unique per bar and for the whole window, exactly — not summed)
 * and the peak online come from the 5-minute records; matches opened,
 * viewing sessions, watch time, refused plays and new accounts from the raw
 * events. A day-by-day window that starts before those records do is read
 * from the daily totals instead, and `resolution` says so.
 */
export async function activity(r: TimeRange) {
  await Promise.all([flush().catch(() => {}), flushSteps().catch(() => {})]);
  const bars: ActivityBar[] = barStarts(r).map((t) => ({
    t, visitors_web: 0, visitors_mobile: 0, signed_in_users: 0, peak_online: 0,
    new_users: 0, matches_opened: 0, watch_sessions: 0, watch_minutes: 0, limit_hits: 0,
  }));
  const bar = (i: unknown) => bars[n(i)] as ActivityBar | undefined;
  const totals = { visitors_web: 0, visitors_mobile: 0, signed_in_users: 0, peak_online: 0, new_users: 0, matches_opened: 0, watch_sessions: 0, watch_minutes: 0, limit_hits: 0 };
  const from = sqlTime(r.from), to = sqlTime(r.to);
  const at = (col: string) => barSql(col, r);

  // Daily totals, for whichever families need them (day bars only: bar i = day i).
  let dailyRows: Record<string, unknown>[] | null = null;
  const daily = async () => (dailyRows ??= await query(
    'SELECT * FROM daily_stats WHERE day BETWEEN ? AND ? ORDER BY day', [r.days[0], r.days[r.days.length - 1]]));
  const dayBar = (row: Record<string, unknown>) => bar(r.days.indexOf(dayKey(row.day)));

  // ── Visitors and peak online
  const since = await visitorDetailSince();
  const visitors: Resolution = resolutionFor(r, since);
  if (visitors === 'daily') {
    for (const row of await daily()) {
      const b = dayBar(row);
      if (!b) continue;
      b.visitors_web = n(row.visitors_web); b.visitors_mobile = n(row.visitors_mobile);
      b.signed_in_users = n(row.signed_in_users); b.peak_online = n(row.peak_online);
    }
    for (const b of bars) {
      totals.visitors_web += b.visitors_web; totals.visitors_mobile += b.visitors_mobile;
      totals.signed_in_users += b.signed_in_users; totals.peak_online = Math.max(totals.peak_online, b.peak_online);
    }
  } else {
    // Steps that started before the window's start but overlap it count (at most 5 minutes early).
    const stepFrom = sqlTime(bucketOf(r.from));
    const v = at('bucket');
    const [perBar, whole, online] = await Promise.all([
      query(`SELECT ${v.sql} AS i, kind, COUNT(DISTINCT visitor) AS n FROM visitor_buckets
             WHERE bucket >= ? AND bucket < ? GROUP BY i, kind`, [...v.params, stepFrom, to]),
      query('SELECT kind, COUNT(DISTINCT visitor) AS n FROM visitor_buckets WHERE bucket >= ? AND bucket < ? GROUP BY kind', [stepFrom, to]),
      query(`SELECT ${v.sql} AS i, MAX(peak) AS n FROM online_buckets WHERE bucket >= ? AND bucket < ? GROUP BY i`, [...v.params, stepFrom, to]),
    ]);
    const field = { web: 'visitors_web', mobile: 'visitors_mobile', user: 'signed_in_users' } as const;
    for (const row of perBar) {
      const b = bar(row.i), f = field[row.kind as Kind];
      if (b && f) b[f] = n(row.n);
    }
    for (const row of whole) {
      const f = field[row.kind as Kind];
      if (f) totals[f] = n(row.n);
    }
    for (const row of online) {
      const b = bar(row.i);
      if (b) b.peak_online = n(row.n);
      totals.peak_online = Math.max(totals.peak_online, n(row.n));
    }
  }

  // ── Events: matches opened, viewing sessions, watch time, refused plays, new accounts
  const keptFrom = Date.now() - retentionDays() * DAY_MS;
  const events: Resolution = r.from >= keptFrom ? 'exact' : r.step === '1d' ? 'daily' : 'partial';
  if (events === 'daily') {
    for (const row of await daily()) {
      const b = dayBar(row);
      if (!b) continue;
      b.new_users = n(row.new_users); b.matches_opened = n(row.matches_opened);
      b.watch_sessions = n(row.watch_sessions); b.watch_minutes = n(row.watch_minutes); b.limit_hits = n(row.limit_hits);
    }
    for (const b of bars) {
      totals.new_users += b.new_users; totals.matches_opened += b.matches_opened;
      totals.watch_sessions += b.watch_sessions; totals.watch_minutes += b.watch_minutes; totals.limit_hits += b.limit_hits;
    }
  } else {
    const g = at('created_at'), w = at('started_at');
    const [grants, watched, denied, joined] = await Promise.all([
      query(`SELECT ${g.sql} AS i, COUNT(*) AS n FROM watch_grants WHERE created_at >= ? AND created_at < ? GROUP BY i`, [...g.params, from, to]),
      query(`SELECT ${w.sql} AS i, COUNT(*) AS n, COALESCE(SUM(seconds_watched), 0) AS secs FROM watch_sessions
             WHERE started_at >= ? AND started_at < ? GROUP BY i`, [...w.params, from, to]),
      query(`SELECT ${g.sql} AS i, COUNT(*) AS n FROM watch_denials WHERE reason = 'limit' AND created_at >= ? AND created_at < ? GROUP BY i`, [...g.params, from, to]),
      query(`SELECT ${g.sql} AS i, COUNT(*) AS n FROM users WHERE created_at >= ? AND created_at < ? GROUP BY i`, [...g.params, from, to]),
    ]);
    let secs = 0;
    for (const row of grants) { const b = bar(row.i); if (b) b.matches_opened = n(row.n); totals.matches_opened += n(row.n); }
    for (const row of watched) {
      const b = bar(row.i);
      if (b) { b.watch_sessions = n(row.n); b.watch_minutes = Math.round(n(row.secs) / 60); }
      totals.watch_sessions += n(row.n); secs += n(row.secs);
    }
    totals.watch_minutes = Math.round(secs / 60);
    for (const row of denied) { const b = bar(row.i); if (b) b.limit_hits = n(row.n); totals.limit_hits += n(row.n); }
    for (const row of joined) { const b = bar(row.i); if (b) b.new_users = n(row.n); totals.new_users += n(row.n); }
  }

  // ── Lists, from the raw events still kept
  const listFrom = sqlTime(Math.max(r.from, keptFrom));
  const [top, hits] = await Promise.all([
    query(`
      SELECT match_id, MAX(match_label) AS label, MAX(league) AS league, COUNT(*) AS viewers
      FROM watch_grants WHERE created_at >= ? AND created_at < ?
      GROUP BY match_id ORDER BY viewers DESC LIMIT 10`, [listFrom, to]),
    query(`
      SELECT t.subject_type, t.user_id, MAX(u.username) AS username, MAX(t.role) AS role, t.ip,
             COUNT(*) AS hits, MAX(t.created_at) AS last_at
      FROM (
        SELECT subject_type, user_id, role, created_at, IF(subject_type = 'guest', ip, NULL) AS ip
        FROM watch_denials WHERE created_at >= ? AND created_at < ?
      ) t LEFT JOIN users u ON u.id = t.user_id
      GROUP BY t.subject_type, t.user_id, t.ip
      ORDER BY hits DESC LIMIT 20`, [listFrom, to]),
  ]);

  return {
    range: describeRange(r),
    retention_days: retentionDays(),
    resolution: { visitors, events },
    detail_since: since !== null ? new Date(since).toISOString() : null,
    series: bars,
    totals,
    top_matches: top.map((m) => ({ match_id: m.match_id, label: m.label, league: m.league, viewers: n(m.viewers) })),
    limit_hits: hits.map((h) => ({
      type: h.subject_type, user_id: h.user_id ? n(h.user_id) : null, username: h.username ?? null,
      role: h.role, ip: h.ip, hits: n(h.hits), last_at: h.last_at ? new Date(h.last_at).toISOString() : null,
    })),
  };
}

export async function todayByRole() {
  const rows = await query(`
    SELECT role, COUNT(*) AS opened, COUNT(DISTINCT subject_key) AS viewers FROM (
      SELECT CASE WHEN g.subject_type = 'guest' THEN 'guest' ELSE COALESCE(u.role, 'user') END AS role, g.subject_key
      FROM watch_grants g LEFT JOIN users u ON u.id = g.user_id
      WHERE g.day = ?
    ) t GROUP BY role`, [today()]);
  return rows.map((r) => ({ role: r.role, opened: Number(r.opened), viewers: Number(r.viewers) }));
}
