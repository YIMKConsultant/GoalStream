import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

/**
 * The admin reports for any time window (1 h, 12 h, 24 h, 7 d, custom),
 * against a real MySQL. Uses its own database, goalstream_test, which is
 * dropped and rebuilt from database/schema.sql — the real database is never
 * touched. Skipped when no MySQL is reachable (e.g. CI without a database).
 */

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
process.env.DB_NAME = 'goalstream_test';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-range-'));   // visitor-key goes here
process.env.DAILY_RESET_TIMEZONE = process.env.DAILY_RESET_TIMEZONE || 'Asia/Kuala_Lumpur';

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.now();
const sqlTime = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');
const step = (t: number) => sqlTime(Math.floor(t / (5 * MIN)) * 5 * MIN);

let skip: string | false = false;
type Mods = {
  exec: typeof import('./pool.js').exec;
  query: typeof import('./pool.js').query;
  pool: typeof import('./pool.js').pool;
  stats: typeof import('./stats.js');
  apiCalls: typeof import('./apiCalls.js');
  crashes: typeof import('./crashes.js');
  ads: typeof import('../ads/ads.js');
  parseRange: typeof import('../timeRange.js').parseRange;
  today: typeof import('./watch.js').today;
};
let m: Mods;
let adId = 0;

const range = (q: Record<string, unknown>) => {
  const p = m.parseRange(q, { presets: ['1h', '12h', '24h', '7d', '30d', '90d', '365d'] });
  if (p.error !== null) throw new Error(p.error);
  return p.range;
};

before(async () => {
  try {
    const admin = await mysql.createConnection({
      host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT) || 3306,
      user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', connectTimeout: 3000,
    });
    await admin.query('DROP DATABASE IF EXISTS goalstream_test');
    await admin.query('CREATE DATABASE goalstream_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci');
    await admin.end();
  } catch (err) {
    skip = `no MySQL available (${(err as Error).message})`;
    return;
  }
  const { applySchema } = await import('./applySchema.js');
  await applySchema();
  const pool = await import('./pool.js');
  m = {
    exec: pool.exec, query: pool.query, pool: pool.pool,
    stats: await import('./stats.js'), apiCalls: await import('./apiCalls.js'), crashes: await import('./crashes.js'),
    ads: await import('../ads/ads.js'), parseRange: (await import('../timeRange.js')).parseRange,
    today: (await import('./watch.js')).today,
  };

  // Visitors per 5-minute step (hashes stand in for real ones).
  const v = (t: number, kind: string, who: string) => m.exec('INSERT IGNORE INTO visitor_buckets (bucket, kind, visitor) VALUES (?, ?, ?)', [step(t), kind, who.padEnd(16, '0')]);
  await v(NOW - 30 * MIN, 'web', 'a');       // a: twice in the last hour — one visitor
  await v(NOW - 10 * MIN, 'web', 'a');
  await v(NOW - 10 * MIN, 'web', 'b');
  await v(NOW - 50 * MIN, 'mobile', 'c');
  await v(NOW - 20 * MIN, 'user', 'u1');
  await v(NOW - 5 * HOUR, 'web', 'd');       // only in 12 h and longer
  await m.exec('INSERT INTO online_buckets (bucket, peak) VALUES (?, 4), (?, 9)', [step(NOW - 20 * MIN), step(NOW - 5 * HOUR)]);
  // Daily totals (for a 7-day window that starts before the 5-minute records).
  await m.exec('INSERT INTO daily_stats (day, visitors_web, visitors_mobile, peak_online) VALUES (?, 42, 7, 11)', [m.today()]);

  // Raw events at known times.
  const grant = (t: number, who: string, match: string) => m.exec(
    `INSERT INTO watch_grants (day, subject_type, subject_key, ip, match_id, match_label, created_at) VALUES (?, 'guest', ?, ?, ?, ?, ?)`,
    [m.today(new Date(t)), who, who, match, `Label ${match}`, sqlTime(t)]);
  await grant(NOW - 30 * MIN, '10.0.0.1', 'm-recent');
  await grant(NOW - 5 * HOUR, '10.0.0.2', 'm-morning');
  await grant(NOW - 20 * HOUR, '10.0.0.3', 'm-yesterday');
  await grant(NOW - 3 * 24 * HOUR, '10.0.0.4', 'm-old');
  await m.exec(`INSERT INTO watch_sessions (match_id, started_at, last_ping_at, seconds_watched) VALUES (?, ?, ?, 600), (?, ?, ?, 1200)`,
    ['m-recent', sqlTime(NOW - 30 * MIN), sqlTime(NOW - 20 * MIN), 'm-morning', sqlTime(NOW - 5 * HOUR), sqlTime(NOW - 5 * HOUR)]);
  await m.exec(`INSERT INTO watch_denials (day, subject_type, ip, role, reason, created_at) VALUES (?, 'guest', '10.0.0.9', 'guest', 'limit', ?)`,
    [m.today(), sqlTime(NOW - 15 * MIN)]);
  await m.exec(`INSERT INTO users (username, email, password_hash, created_at) VALUES ('fresh', 'fresh@example.invalid', 'x', ?)`, [sqlTime(NOW - 40 * MIN)]);

  // API calls three hours ago (only in 12 h and longer).
  await m.exec(`INSERT INTO api_call_buckets (bucket, source, endpoint, client, calls, errors) VALUES (?, 'upstream', '/matches', 'server', 10, 0)`, [step(NOW - 3 * HOUR)]);

  // An ad, seen 30 minutes and 5 hours ago.
  const ad = await m.exec(`INSERT INTO ads (title, media_path, media_type, mime_type, file_size, sha256, placements)
                           VALUES ('Test ad', 'x.png', 'image', 'image/png', 1, ?, 'home_top')`, ['0'.repeat(64)]);
  adId = Number(ad.insertId);
  await m.exec(`INSERT INTO ad_stat_buckets (ad_id, bucket, platform, placement, impressions, clicks) VALUES (?, ?, 'web', 'home_top', 5, 1), (?, ?, 'app', 'home_top', 7, 0)`,
    [adId, step(NOW - 30 * MIN), adId, step(NOW - 5 * HOUR)]);

  // Crashes 30 minutes and 5 hours ago.
  await m.exec(`INSERT INTO app_crashes (platform, signature, message, created_at) VALUES ('web', 'aaaaaaaaaaaaaaaa', 'Recent', ?), ('web', 'bbbbbbbbbbbbbbbb', 'Older', ?)`,
    [sqlTime(NOW - 30 * MIN), sqlTime(NOW - 5 * HOUR)]);
});

after(async () => {
  if (skip) return;
  await m.pool.end();
});

test('unique visitors are exact for the last hour — counted once across steps', async (t) => {
  if (skip) return t.skip(skip);
  const a = await m.stats.activity(range({ range: '1h' }));
  assert.equal(a.resolution.visitors, 'exact');
  assert.equal(a.totals.visitors_web, 2, 'a (twice) and b');
  assert.equal(a.totals.visitors_mobile, 1);
  assert.equal(a.totals.signed_in_users, 1);
  assert.equal(a.totals.peak_online, 4);
  assert.equal(a.series.length, 13);
  assert.equal(a.series.reduce((s, b) => s + b.visitors_web, 0), 3, 'per bar, a counts in each of its two steps');
});

test('12 and 24 hours include earlier visitors and events', async (t) => {
  if (skip) return t.skip(skip);
  const h12 = await m.stats.activity(range({ range: '12h' }));
  assert.equal(h12.totals.visitors_web, 3);
  assert.equal(h12.totals.peak_online, 9);
  assert.equal(h12.totals.matches_opened, 2);
  assert.equal(h12.totals.watch_sessions, 2);
  assert.equal(h12.totals.watch_minutes, 30);
  const h24 = await m.stats.activity(range({ range: '24h' }));
  assert.equal(h24.totals.matches_opened, 3);
  const h1 = await m.stats.activity(range({ range: '1h' }));
  assert.equal(h1.totals.matches_opened, 1);
  assert.equal(h1.totals.limit_hits, 1);
  assert.equal(h1.totals.new_users, 1);
  assert.deepEqual(h1.top_matches.map((x) => x.match_id), ['m-recent']);
  assert.equal(h1.limit_hits.length, 1);
});

test('a custom window counts only what falls inside it', async (t) => {
  if (skip) return t.skip(skip);
  const a = await m.stats.activity(range({ from: new Date(NOW - 6 * HOUR).toISOString(), to: new Date(NOW - 4 * HOUR).toISOString() }));
  assert.equal(a.range.preset, 'custom');
  assert.equal(a.totals.matches_opened, 1, 'only the grant 5 hours ago');
  assert.equal(a.totals.visitors_web, 1, 'only d');
  assert.equal(a.totals.visitors_mobile, 0);
});

test('a day-by-day window older than the 5-minute records uses the daily totals and says so', async (t) => {
  if (skip) return t.skip(skip);
  const a = await m.stats.activity(range({ range: '7d' }));
  assert.equal(a.resolution.visitors, 'daily');
  assert.equal(a.totals.visitors_web, 42);
  assert.equal(a.totals.peak_online, 11);
  assert.equal(a.resolution.events, 'exact', 'events are kept 90 days, so 7 days is exact');
  assert.equal(a.totals.matches_opened, 4);
});

test('visits are recorded per 5-minute step as a hash, never the IP', async (t) => {
  if (skip) return t.skip(skip);
  m.stats.visit('9.9.9.9', 'web');
  m.stats.visit('9.9.9.9', 'web');
  m.stats.visit('9.9.9.9', 'mobile', 77);
  await m.stats.flushSteps();
  const rows = await m.query('SELECT kind, visitor FROM visitor_buckets WHERE bucket = ?', [step(Date.now())]);
  assert.equal(rows.filter((r) => r.kind === 'web').length, 1);
  assert.equal(rows.filter((r) => r.kind === 'mobile').length, 1);
  assert.equal(rows.filter((r) => r.kind === 'user').length, 1);
  assert.ok(rows.every((r) => !String(r.visitor).includes('9.9.9.9') && String(r.visitor).length === 16));
  const a = await m.stats.activity(range({ range: '1h' }));
  assert.equal(a.totals.visitors_web, 3);
});

test('API calls are reported per window, with today’s totals alongside', async (t) => {
  if (skip) return t.skip(skip);
  for (let i = 0; i < 3; i++) m.apiCalls.countUpstream('/matches?page=1', false);
  m.apiCalls.countIncoming('/api/matches', 'web', 200);
  m.apiCalls.countIncoming('/api/matches', 'web', 200);
  m.apiCalls.countIncoming('/api/matches', 'web', 503);
  m.apiCalls.countIncoming('/api/status', 'mobile', 200);
  const h1 = await m.apiCalls.report(range({ range: '1h' }));
  assert.equal(h1.resolution, 'exact');
  assert.equal(h1.totals.upstream, 3);
  assert.equal(h1.totals.incoming_web, 3);
  assert.equal(h1.totals.incoming_errors, 1);
  assert.equal(h1.totals.incoming_mobile, 1);
  assert.equal(h1.today.upstream, 3);
  assert.equal(h1.endpoints.find((e) => e.endpoint === '/matches')?.calls, 3);
  const h12 = await m.apiCalls.report(range({ range: '12h' }));
  assert.equal(h12.totals.upstream, 13, 'plus the 10 calls three hours ago');
});

test('ad counts per window, per ad tracking with its best bar, and the CSV', async (t) => {
  if (skip) return t.skip(skip);
  const h1 = await m.ads.report(range({ range: '1h' }), null);
  assert.equal(h1.totals.impressions, 5);
  assert.equal(h1.totals.clicks, 1);
  const h12 = await m.ads.report(range({ range: '12h' }), adId);
  assert.equal(h12.totals.impressions, 12);
  assert.deepEqual(h12.by_platform.map((p) => [p.platform, p.impressions]).sort(), [['app', 7], ['web', 5]]);

  const [row] = await m.query('SELECT * FROM ads WHERE id = ?', [adId]);
  const tr = await m.ads.adTracking(row as never, range({ range: '12h' }));
  assert.equal(tr.totals.impressions, 12);
  assert.equal(tr.best?.impressions, 7);
  assert.equal(tr.previous, null, 'the 12 hours before are not covered by 5-minute counts yet: no unfair comparison');
  const all = await m.ads.adTracking(row as never, 'all');
  assert.equal(all.range.preset, 'all');

  const csv = await m.ads.adTrackingCsv(row as never, range({ range: '12h' }));
  const lines = csv.trim().split('\n');
  assert.equal(lines[0], 'period_start_utc,step,placement,device,impressions,clicks,ctr_percent');
  assert.equal(lines.length, 3);

  // A real click is counted per day and per 5-minute step.
  m.ads.countClick(row as never, 'web', null, '8.8.8.8');
  await m.ads.flushCounts();
  const [daily] = await m.query('SELECT SUM(clicks) AS c FROM ad_stats WHERE ad_id = ?', [adId]);
  const [steps] = await m.query('SELECT SUM(clicks) AS c FROM ad_stat_buckets WHERE ad_id = ? AND bucket = ?', [adId, step(Date.now())]);
  assert.equal(Number(daily.c), 1);
  assert.equal(Number(steps.c), 1);
});

test('crash groups are listed for the window only', async (t) => {
  if (skip) return t.skip(skip);
  const h1 = await m.crashes.summary(NOW - HOUR, NOW + MIN);
  assert.deepEqual(h1.map((c) => (c as unknown as { message: string }).message), ['Recent']);
  const h12 = await m.crashes.summary(NOW - 12 * HOUR, NOW + MIN);
  assert.equal(h12.length, 2);
});
