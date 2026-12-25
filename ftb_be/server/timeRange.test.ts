import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { barSql, barStarts, bucketOf, dayStart, parseRange, previousRange, resolutionFor, STEP_MS } from './timeRange.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
// 14 Nov 2026, 15:42:30 UTC = 23:42:30 in Kuala Lumpur (UTC+8, no DST).
const NOW = Date.UTC(2026, 10, 14, 15, 42, 30);

beforeEach(() => { process.env.DAILY_RESET_TIMEZONE = 'Asia/Kuala_Lumpur'; });

const parse = (q: Record<string, unknown>, opts = {}) => {
  const p = parseRange(q, { now: NOW, ...opts });
  if (p.error !== null) throw new Error(p.error);
  return p.range;
};

test('rolling hour presets end now and use 5-minute or hourly bars', () => {
  const h1 = parse({ range: '1h' });
  assert.equal(h1.to, NOW);
  assert.equal(h1.from, NOW - HOUR);
  assert.equal(h1.step, '5m');
  assert.equal(h1.origin, Date.UTC(2026, 10, 14, 14, 40), 'bars start on a 5-minute boundary');
  assert.equal(h1.bars, 13, '14:40 … 15:40 — the first and last bars are partly inside');

  const h12 = parse({ range: '12h' });
  assert.equal(h12.step, '1h');
  assert.equal(h12.bars, 13);
  const h24 = parse({ range: '24h' });
  assert.equal(h24.step, '1h');
  assert.equal(h24.bars, 25);
  assert.deepEqual(h24.days, ['2026-11-13', '2026-11-14'], 'touches yesterday and today (Kuala Lumpur)');
});

test('day presets cover whole days in the reset timezone, ending with today so far', () => {
  const d7 = parse({ range: '7d' });
  const midnightToday = Date.UTC(2026, 10, 13, 16, 0);     // 14 Nov 00:00 in Kuala Lumpur
  assert.equal(dayStart(NOW), midnightToday);
  assert.equal(d7.from, midnightToday - 6 * DAY);
  assert.equal(d7.to, NOW);
  assert.equal(d7.step, '1d');
  assert.equal(d7.bars, 7);
  assert.deepEqual(d7.days, ['2026-11-08', '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14']);
  assert.equal(parse({ range: '30d' }).bars, 30);
  assert.equal(parse({ range: '90d' }).bars, 90);
});

test('the older ?days=N still works', () => {
  const r = parse({ days: '30' });
  assert.equal(r.step, '1d');
  assert.equal(r.bars, 30);
  assert.equal(parse({}).preset, '30d', 'nothing given: 30 days');
});

test('a custom window keeps its exact times and picks bars by length', () => {
  const from = new Date(Date.UTC(2026, 10, 12, 14, 7)).toISOString();
  const to = new Date(Date.UTC(2026, 10, 13, 2, 7)).toISOString();     // 12 h, across midnight
  const r = parse({ from, to });
  assert.equal(r.preset, 'custom');
  assert.equal(r.from, Date.parse(from));
  assert.equal(r.to, Date.parse(to));
  assert.equal(r.step, '1h');
  assert.equal(r.origin, Date.UTC(2026, 10, 12, 14, 0));
  assert.equal(r.bars, 13);

  assert.equal(parse({ from: new Date(NOW - 2 * HOUR).toISOString() }).to, NOW, 'no end: until now');
  assert.equal(parse({ from: new Date(NOW - 10 * DAY).toISOString(), to: new Date(NOW).toISOString() }).step, '1d');
  assert.equal(parse({ from: new Date(NOW - 3 * HOUR).toISOString(), to: new Date(NOW).toISOString() }).step, '5m');
});

test('an end in the future is cut at now', () => {
  const r = parse({ from: new Date(NOW - HOUR).toISOString(), to: new Date(NOW + DAY).toISOString() });
  assert.equal(r.to, NOW);
});

test('unusable windows are refused with a clear message', () => {
  const err = (q: Record<string, unknown>) => parseRange(q, { now: NOW }).error;
  assert.match(err({ from: 'yesterday' }) ?? '', /start date and time is not valid/);
  assert.match(err({ from: new Date(NOW - HOUR).toISOString(), to: 'soon' }) ?? '', /end date and time is not valid/);
  assert.match(err({ from: new Date(NOW).toISOString(), to: new Date(NOW - HOUR).toISOString() }) ?? '', /before the end/);
  assert.match(err({ from: new Date(NOW - 2 * MIN).toISOString(), to: new Date(NOW).toISOString() }) ?? '', /at least 5 minutes/);
  assert.match(err({ from: new Date(NOW - 800 * DAY).toISOString() }) ?? '', /at most 730 days/);
  assert.match(err({ range: '5y' }) ?? '', /Unknown range/);
});

test('every bar start is listed, and the SQL puts a time in the right bar', () => {
  const r = parse({ range: '1h' });
  const starts = barStarts(r);
  assert.equal(starts.length, r.bars);
  assert.equal(starts[0], new Date(r.origin).toISOString());
  assert.equal(Date.parse(starts[1]) - Date.parse(starts[0]), STEP_MS['5m']);
  const b = barSql('created_at', r);
  assert.match(b.sql, /FLOOR\(\(UNIX_TIMESTAMP\(created_at\) - \?\) \/ \?\)/);
  assert.deepEqual(b.params, [r.origin / 1000, 300]);
  const t = Date.UTC(2026, 10, 14, 15, 1);               // 15:01 → bar starting 15:00 = index 4
  assert.equal(Math.floor((t / 1000 - b.params[0]) / b.params[1]), 4);
});

test('the previous window is the same length just before', () => {
  const r = parse({ range: '24h' });
  const p = previousRange(r);
  assert.equal(p.to, r.from);
  assert.equal(p.to - p.from, r.to - r.from);
});

test('detailed records decide how a window is read', () => {
  const r24 = parse({ range: '24h' });
  const r7 = parse({ range: '7d' });
  assert.equal(resolutionFor(r24, NOW - 2 * DAY), 'exact');
  assert.equal(resolutionFor(r24, NOW - HOUR), 'partial', 'hourly bars before the records start are empty');
  assert.equal(resolutionFor(r7, NOW - 2 * DAY), 'daily', 'a day-by-day window falls back to the daily totals');
  assert.equal(resolutionFor(r7, null), 'daily');
  assert.equal(resolutionFor(r24, null), 'partial');
});

test('5-minute steps', () => {
  assert.equal(bucketOf(Date.UTC(2026, 10, 14, 15, 42, 30)), Date.UTC(2026, 10, 14, 15, 40));
});
