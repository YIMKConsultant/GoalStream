import { resetTimezone, resetsAt, today } from './db/watch.js';

/**
 * The time window an admin report covers, and how it is cut into chart bars.
 *
 * Every tracking page (Activity, API calls, Crashes, Ads) takes the same
 * query: ?range=1h|12h|24h|7d|30d|90d|365d, or ?from=…&to=… (ISO 8601, any
 * time), or the older ?days=N. Rolling hours end now; day ranges cover whole
 * days in DAILY_RESET_TIMEZONE, ending with today so far — the same days the
 * daily tables are kept in.
 *
 * Bars: up to 3 hours in 5-minute steps, up to 3 days in hours, longer in
 * days. Detailed counts are stored in 5-minute steps, so any window is exact
 * to within 5 minutes.
 */

export type Step = '5m' | '1h' | '1d';
export const STEP_MS: Record<Step, number> = { '5m': 5 * 60_000, '1h': 3_600_000, '1d': 86_400_000 };
export const BUCKET_MS = STEP_MS['5m'];

const HOUR = 3_600_000;
const DAY = 86_400_000;
const HOUR_PRESETS: Record<string, number> = { '1h': 1, '12h': 12, '24h': 24 };
const DAY_PRESETS: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90, '365d': 365 };

export interface TimeRange {
  /** The preset ('24h', '7d'…) or 'custom'. */
  preset: string;
  /** Window, epoch ms: [from, to). */
  from: number;
  to: number;
  step: Step;
  /** Start of bar 0; bar i covers [origin + i·step, origin + (i+1)·step). */
  origin: number;
  bars: number;
  /** Every day (YYYY-MM-DD, reset timezone) the window touches, oldest first. */
  days: string[];
}

/** Start of the reset-timezone day that contains t. */
export function dayStart(t: number): number {
  return Date.parse(resetsAt(new Date(t))) - DAY;
}

/** The 5-minute step t falls in (what the detailed tables are keyed by). */
export const bucketOf = (t: number) => Math.floor(t / BUCKET_MS) * BUCKET_MS;

/** A MySQL DATETIME (UTC) for epoch ms. */
export const sqlTime = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');

function stepFor(span: number): Step {
  if (span <= 3 * HOUR) return '5m';
  if (span <= 3 * DAY) return '1h';
  return '1d';
}

/** A window [from, to) with its bars (see stepFor). */
export function makeRange(preset: string, from: number, to: number): TimeRange {
  const step = stepFor(to - from);
  const origin = step === '1d' ? dayStart(from) : Math.floor(from / STEP_MS[step]) * STEP_MS[step];
  const bars = Math.max(1, Math.ceil((to - origin) / STEP_MS[step]));
  const days: string[] = [];
  for (let d = dayStart(from); d < to; d += DAY) {
    const day = today(new Date(d + HOUR));       // an hour in, clear of any DST edge
    if (days[days.length - 1] !== day) days.push(day);
  }
  return { preset, from, to, step, origin, bars, days };
}

/** `error` is set (and `range` null) when the query is not a usable window. */
export type ParsedRange = { range: TimeRange; error: null } | { range: null; error: string };

/**
 * Reads ?range= / ?from=&to= / ?days= from a request query. `presets` are the
 * ones the page offers; `maxDays` bounds how far back a custom window may start.
 */
export function parseRange(
  q: Record<string, unknown>,
  opts: { fallback?: string; presets?: string[]; maxDays?: number; now?: number } = {},
): ParsedRange {
  const now = opts.now ?? Date.now();
  const presets = opts.presets ?? ['1h', '12h', '24h', '7d', '30d', '90d'];
  const maxDays = opts.maxDays ?? 730;
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

  const fromRaw = str(q.from);
  const toRaw = str(q.to);
  if (fromRaw || toRaw) {
    const from = Date.parse(fromRaw);
    let to = toRaw ? Date.parse(toRaw) : now;
    if (!Number.isFinite(from)) return { range: null, error: 'The start date and time is not valid.' };
    if (!Number.isFinite(to)) return { range: null, error: 'The end date and time is not valid.' };
    to = Math.min(to, now);
    if (from >= to) return { range: null, error: 'The start must be before the end (and before now).' };
    if (to - from < BUCKET_MS) return { range: null, error: 'Choose a window of at least 5 minutes.' };
    if (from < now - maxDays * DAY) return { range: null, error: `Data goes back at most ${maxDays} days.` };
    return { range: makeRange('custom', from, to), error: null };
  }

  let preset = str(q.range);
  // Older pages and links ask for ?days=N.
  if (!preset && str(q.days)) {
    const n = Math.floor(Number(q.days));
    if (Number.isFinite(n) && n >= 1) preset = `${Math.min(n, 365)}d`;
  }
  if (!preset) preset = opts.fallback ?? '30d';

  if (HOUR_PRESETS[preset]) return { range: makeRange(preset, now - HOUR_PRESETS[preset] * HOUR, now), error: null };
  const days = DAY_PRESETS[preset] ?? (/^\d{1,3}d$/.test(preset) ? Number(preset.slice(0, -1)) : NaN);
  if (Number.isFinite(days) && days >= 1 && days <= 365 && (presets.includes(preset) || /^\d{1,3}d$/.test(preset))) {
    return { range: makeRange(preset, dayStart(now) - (days - 1) * DAY, now), error: null };
  }
  return { range: null, error: `Unknown range "${preset}". Use ${presets.join(', ')} or a custom from / to.` };
}

/** SQL for the bar a timestamp column falls in, with its two parameters (seconds). */
export function barSql(column: string, r: TimeRange): { sql: string; params: number[] } {
  return { sql: `FLOOR((UNIX_TIMESTAMP(${column}) - ?) / ?)`, params: [r.origin / 1000, STEP_MS[r.step] / 1000] };
}

/** The start of every bar, ISO, oldest first. */
export const barStarts = (r: TimeRange) => Array.from({ length: r.bars }, (_, i) => new Date(r.origin + i * STEP_MS[r.step]).toISOString());

/** The window as the client receives it. */
export const describeRange = (r: TimeRange) => ({
  preset: r.preset,
  from: new Date(r.from).toISOString(),
  to: new Date(r.to).toISOString(),
  step: r.step,
  /** The timezone day bars follow (DAILY_RESET_TIMEZONE); label them in it. */
  tz: resetTimezone(),
});

/** The same length of time just before this window (for comparisons). */
export const previousRange = (r: TimeRange): TimeRange => makeRange(r.preset, r.from - (r.to - r.from), r.from);

/**
 * How a report's numbers were found:
 *   exact    from the detailed (5-minute / per-event) records
 *   daily    from the daily totals, for a day-by-day window that starts
 *            before the detailed records do (unique visitors are then summed per day)
 *   partial  detailed records, but they start inside the window: earlier bars are empty
 */
export type Resolution = 'exact' | 'daily' | 'partial';

export function resolutionFor(r: TimeRange, detailSince: number | null): Resolution {
  if (detailSince !== null && r.from >= detailSince - BUCKET_MS) return 'exact';
  return r.step === '1d' ? 'daily' : 'partial';
}
