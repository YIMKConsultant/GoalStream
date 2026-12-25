import { exec, one, query } from './pool.js';
import { today } from './watch.js';
import { retentionDays } from './stats.js';
import type { Client } from './users.js';
import { barSql, barStarts, bucketOf, describeRange, resolutionFor, sqlTime, type TimeRange } from '../timeRange.js';

/**
 * API call counters for the admin Activity page, in two kinds:
 *
 *   upstream  requests this server sends to RapidAPI (they spend the plan)
 *   incoming  requests the website and the app send to this API
 *
 * Counted in memory per endpoint / client, both per day (api_call_daily) and
 * per 5-minute step (api_call_buckets, so any window — the last hour, a custom
 * time — is exact), and added to the tables every minute and before the admin
 * page reads them. Counting costs a map update; a restart loses at most the
 * last minute. Rows older than RETENTION_DAYS are deleted.
 */

export type CallSource = 'upstream' | 'incoming';
/** Upstream calls come from the server itself. */
type CallClient = Client | 'server';

interface Pending { day: string; source: CallSource; endpoint: string; client: CallClient; calls: number; errors: number }
interface PendingStep { step: number; source: CallSource; endpoint: string; client: CallClient; calls: number; errors: number }

let pending = new Map<string, Pending>();
let pendingSteps = new Map<string, PendingStep>();

function add(source: CallSource, endpoint: string, client: CallClient, failed: boolean) {
  const day = today();
  // Endpoint labels are bounded (route patterns), but cap them anyway.
  const label = endpoint.slice(0, 96);
  const key = `${day}|${source}|${label}|${client}`;
  let row = pending.get(key);
  if (!row) {
    if (pending.size > 5000) return;   // a flood of new labels: never grow without bound
    row = { day, source, endpoint: label, client, calls: 0, errors: 0 };
    pending.set(key, row);
  }
  row.calls++;
  if (failed) row.errors++;

  const step = bucketOf(Date.now());
  const stepKey = `${step}|${source}|${label}|${client}`;
  let s = pendingSteps.get(stepKey);
  if (!s) {
    if (pendingSteps.size > 20000) return;
    s = { step, source, endpoint: label, client, calls: 0, errors: 0 };
    pendingSteps.set(stepKey, s);
  }
  s.calls++;
  if (failed) s.errors++;
}

/**
 * "/matches?status=live&page=3" → "/matches?status=live": the page number
 * is dropped, the live / full refresh kept apart.
 */
export function upstreamLabel(endpoint: string): string {
  const [path, qs = ''] = endpoint.split('?');
  const status = new URLSearchParams(qs).get('status');
  return status ? `${path}?status=${status}` : path;
}

/** One request to RapidAPI. `failed`: no answer, or an error status. */
export function countUpstream(endpoint: string, failed: boolean) {
  add('upstream', upstreamLabel(endpoint), 'server', failed);
}

/** One request to this API. `endpoint` is the route pattern, e.g. /api/matches/:id. */
export function countIncoming(endpoint: string, client: Client, status: number) {
  add('incoming', endpoint, client, status >= 500);
}

/** Add the counts so far to the tables. On a database error they are kept for the next try. */
export async function flush() {
  if (pending.size) {
    const rows = [...pending.values()];
    pending = new Map();
    try {
      await exec(
        `INSERT INTO api_call_daily (day, source, endpoint, client, calls, errors) VALUES ${rows.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}
         ON DUPLICATE KEY UPDATE calls = calls + VALUES(calls), errors = errors + VALUES(errors)`,
        rows.flatMap((r) => [r.day, r.source, r.endpoint, r.client, r.calls, r.errors]),
      );
    } catch (err) {
      for (const r of rows) {
        const key = `${r.day}|${r.source}|${r.endpoint}|${r.client}`;
        const row = pending.get(key);
        if (row) { row.calls += r.calls; row.errors += r.errors; } else pending.set(key, r);
      }
      throw err;
    }
  }
  if (pendingSteps.size) {
    const rows = [...pendingSteps.values()];
    pendingSteps = new Map();
    try {
      for (let i = 0; i < rows.length; i += 500) {
        const chunk = rows.slice(i, i + 500);
        await exec(
          `INSERT INTO api_call_buckets (bucket, source, endpoint, client, calls, errors) VALUES ${chunk.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}
           ON DUPLICATE KEY UPDATE calls = calls + VALUES(calls), errors = errors + VALUES(errors)`,
          chunk.flatMap((r) => [sqlTime(r.step), r.source, r.endpoint, r.client, r.calls, r.errors]),
        );
      }
      if (detailSince === null) detailSince = undefined;   // look again: there is data now
    } catch (err) {
      for (const r of rows) {
        const key = `${r.step}|${r.source}|${r.endpoint}|${r.client}`;
        const row = pendingSteps.get(key);
        if (row) { row.calls += r.calls; row.errors += r.errors; } else pendingSteps.set(key, r);
      }
      throw err;
    }
  }
}

export async function purge() {
  await exec('DELETE FROM api_call_daily WHERE day < CURRENT_DATE - INTERVAL ? DAY', [retentionDays()]);
  await exec('DELETE FROM api_call_buckets WHERE bucket < UTC_TIMESTAMP() - INTERVAL ? DAY', [retentionDays()]);
  detailSince = undefined;
}

/** Flush every minute, purge once a day. */
export function startJobs() {
  const safe = (fn: () => Promise<void>, what: string) => () => fn().catch((e) => console.warn(`[ApiCalls] ${what} failed:`, e.message));
  setInterval(safe(flush, 'flush'), 60_000).unref();
  setInterval(safe(purge, 'purge'), 24 * 3600_000).unref();
}

// When the 5-minute records start (null: none yet).
let detailSince: number | null | undefined;
async function stepDetailSince(): Promise<number | null> {
  if (detailSince === undefined || detailSince === null) {
    const r = await one<{ t: Date | string | null }>('SELECT MIN(bucket) AS t FROM api_call_buckets');
    detailSince = r?.t ? new Date(typeof r.t === 'string' ? r.t.replace(' ', 'T') + 'Z' : r.t).getTime() : null;
  }
  return detailSince;
}

const dayKey = (d: unknown) => (typeof d === 'string' ? d.slice(0, 10) : new Date(d as Date).toISOString().slice(0, 10));
const n = (v: unknown) => Number(v ?? 0);

export interface CallBar { t: string; upstream: number; upstream_errors: number; incoming_web: number; incoming_mobile: number; incoming_errors: number }

/**
 * The admin Activity page's "API calls" section for one window: a bar per
 * step, the window's totals, every endpoint's calls in the window and today,
 * and today's totals (for the "today" cards, whatever the window).
 */
export async function report(r: TimeRange) {
  await flush().catch(() => {});
  const since = await stepDetailSince();
  const resolution = resolutionFor(r, since);
  const bars: CallBar[] = barStarts(r).map((t) => ({ t, upstream: 0, upstream_errors: 0, incoming_web: 0, incoming_mobile: 0, incoming_errors: 0 }));

  let perBar: Record<string, unknown>[];
  let endpoints: Record<string, unknown>[];
  if (resolution === 'daily') {
    const span = [r.days[0], r.days[r.days.length - 1]];
    [perBar, endpoints] = await Promise.all([
      query(`SELECT day, source, client, SUM(calls) AS calls, SUM(errors) AS errors
             FROM api_call_daily WHERE day BETWEEN ? AND ? GROUP BY day, source, client`, span),
      query(`SELECT source, endpoint, SUM(calls) AS calls, SUM(errors) AS errors
             FROM api_call_daily WHERE day BETWEEN ? AND ? GROUP BY source, endpoint ORDER BY calls DESC LIMIT 100`, span),
    ]);
    perBar = perBar.map((row) => ({ ...row, i: r.days.indexOf(dayKey(row.day)) }));
  } else {
    const b = barSql('bucket', r);
    const window = [sqlTime(bucketOf(r.from)), sqlTime(r.to)];
    [perBar, endpoints] = await Promise.all([
      query(`SELECT ${b.sql} AS i, source, client, SUM(calls) AS calls, SUM(errors) AS errors
             FROM api_call_buckets WHERE bucket >= ? AND bucket < ? GROUP BY i, source, client`, [...b.params, ...window]),
      query(`SELECT source, endpoint, SUM(calls) AS calls, SUM(errors) AS errors
             FROM api_call_buckets WHERE bucket >= ? AND bucket < ? GROUP BY source, endpoint ORDER BY calls DESC LIMIT 100`, window),
    ]);
  }

  for (const row of perBar) {
    const bar = bars[n(row.i)];
    if (!bar) continue;
    const calls = n(row.calls), errors = n(row.errors);
    if (row.source === 'upstream') { bar.upstream += calls; bar.upstream_errors += errors; }
    else {
      if (row.client === 'mobile') bar.incoming_mobile += calls; else bar.incoming_web += calls;
      bar.incoming_errors += errors;
    }
  }
  const totals = bars.reduce((t, b) => ({
    upstream: t.upstream + b.upstream, upstream_errors: t.upstream_errors + b.upstream_errors,
    incoming_web: t.incoming_web + b.incoming_web, incoming_mobile: t.incoming_mobile + b.incoming_mobile,
    incoming_errors: t.incoming_errors + b.incoming_errors,
  }), { upstream: 0, upstream_errors: 0, incoming_web: 0, incoming_mobile: 0, incoming_errors: 0 });

  // Today (in the reset timezone), whatever the window — for the "today" cards and column.
  const day = today();
  const todayRows = await query(`SELECT source, endpoint, client, SUM(calls) AS calls FROM api_call_daily WHERE day = ? GROUP BY source, endpoint, client`, [day]);
  const todayBy = new Map<string, number>();
  const todayTotals = { upstream: 0, incoming_web: 0, incoming_mobile: 0 };
  for (const row of todayRows) {
    const k = `${row.source}|${row.endpoint}`;
    todayBy.set(k, (todayBy.get(k) ?? 0) + n(row.calls));
    if (row.source === 'upstream') todayTotals.upstream += n(row.calls);
    else if (row.client === 'mobile') todayTotals.incoming_mobile += n(row.calls);
    else todayTotals.incoming_web += n(row.calls);
  }

  return {
    range: describeRange(r),
    retention_days: retentionDays(),
    resolution,
    detail_since: since !== null ? new Date(since).toISOString() : null,
    series: bars,
    totals,
    today: { day, ...todayTotals },
    endpoints: endpoints.map((row) => ({
      source: row.source as CallSource, endpoint: String(row.endpoint),
      calls: n(row.calls), errors: n(row.errors), today: todayBy.get(`${row.source}|${row.endpoint}`) ?? 0,
    })),
  };
}
