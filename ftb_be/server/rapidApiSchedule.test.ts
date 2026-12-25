import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { RapidApiFootballService } from './rapidApi.js';

/**
 * When RapidAPI is called. A fake clock and a fake upstream count every
 * request: the full list must cost FEED_REFRESH_SECONDS × RAPIDAPI_MAX_PAGES
 * whatever happens, live scores only while someone is watching a live game,
 * reads nothing, and an outage must back off instead of retrying every tick.
 */

const STEP = 5_000;                 // the scheduler's tick
const MIN = 60_000;

beforeEach(() => {
  process.env.RAPIDAPI_KEY = 'test-key-0123456789abcdef';
  process.env.RAPIDAPI_HOST = 'example.p.rapidapi.com';
  process.env.FEED_REFRESH_SECONDS = '900';
  process.env.LIVE_REFRESH_SECONDS = '60';
  process.env.RAPIDAPI_MAX_PAGES = '3';
  process.env.RAPIDAPI_FETCH = 'true';
});

interface Upstream { full: number; live: number; down: boolean }

/** A service on a fake clock with a fake RapidAPI. `liveGames`: how many games are in play. */
function setup(liveGames: number) {
  let clock = Date.now();
  const up: Upstream = { full: 0, live: 0, down: false };
  const secs = (ms: number) => Math.floor(ms / 1000);
  const game = (i: number, live: boolean) => ({
    match_status: live ? 'live' : 'vs',
    match_time: secs(live ? clock - 20 * MIN : clock + (5 * 60 + i) * MIN),
    home_team_name: `Home Side ${i}`,
    away_team_name: `Away Side ${i}`,
    league_name: 'Test League',
    homeTeamScore: live ? 1 : 0,
    awayTeamScore: 0,
    servers: [],
  });
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    const isLive = url.searchParams.get('status') === 'live';
    if (isLive) up.live++; else up.full++;
    if (up.down) return new Response('{"message":"upstream down"}', { status: 503 });
    const page = Number(url.searchParams.get('page')) || 1;
    const body = isLive
      ? { matches: Array.from({ length: liveGames }, (_, i) => game(i, true)), pagination: { page: 1, totalPages: 1, hasNext: false } }
      : {
          matches: Array.from({ length: 20 }, (_, i) => game((page - 1) * 20 + i, (page - 1) * 20 + i < liveGames)),
          pagination: { page, perPage: 20, total: 2100, totalPages: 105, hasNext: true },
        };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'x-ratelimit-requests-limit': '55000',
        'x-ratelimit-requests-remaining': '50000',
        'x-ratelimit-requests-reset': '3600',
      },
    });
  }) as typeof fetch;
  const svc = new RapidApiFootballService({ now: () => clock, fetch: fetchImpl, diskCache: null, upcoming: () => [] });
  /** Moves the clock forward tick by tick, as the server's scheduler would run. */
  const advance = async (ms: number, onTick?: () => Promise<unknown>) => {
    for (let t = 0; t < ms; t += STEP) {
      clock += STEP;
      await svc.schedule();
      if (onTick) await onTick();
    }
  };
  return { svc, up, advance };
}

test('with nobody on the site, a whole day costs 96 full refreshes × 3 pages and no live calls', async () => {
  const { svc, up, advance } = setup(5);
  await svc.schedule();                                       // first refresh at start-up
  let reads = 0;
  // Pages, the app, the stream centre and the monitor read all day long: no extra calls.
  await advance(24 * 60 * MIN - STEP, async () => {
    if (++reads % 120 === 0) {
      await Promise.all([svc.getMatches({ status: 'all' }), svc.getStatus(), svc.getLeagues(), svc.getTeams()]);
    }
  });
  assert.equal(up.full, 96 * 3);
  assert.equal(up.live, 0);
});

test('reading fixtures never calls RapidAPI', async () => {
  const { svc, up } = setup(5);
  await svc.schedule();
  const before = up.full + up.live;
  for (let i = 0; i < 500; i++) {
    await svc.getMatches({ status: 'live' });
    await svc.getStatus();
  }
  assert.equal(up.full + up.live, before);
});

test('the first viewer gets live scores at once, then every minute; when they leave, live calls stop', async () => {
  const { svc, up, advance } = setup(5);
  await svc.schedule();                                       // full list at 0:00
  await advance(5 * MIN);                                     // nobody on the site
  assert.equal(up.live, 0);

  await svc.viewersChanged(1);                                // 5:00 — scores are 5 min old
  assert.equal(up.live, 1, 'refreshed the moment the viewer arrived');

  await svc.viewersChanged(2);                                // a second viewer adds nothing
  assert.equal(up.live, 1);

  await advance(9 * MIN);                                     // 5:05 … 14:00 — every 60 s
  assert.equal(up.live, 10);

  await svc.viewersChanged(0);                                // everyone leaves
  await advance(30 * MIN);
  assert.equal(up.live, 10, 'no live calls without viewers');
});

test('with no game live or near kickoff, viewers cost no live calls', async () => {
  const { svc, up, advance } = setup(0);                      // every game is hours away
  await svc.schedule();
  await svc.viewersChanged(3);
  await advance(60 * MIN);
  assert.equal(up.live, 0);
  assert.equal(up.full, 5 * 3, 'the full list keeps its 15-minute schedule (0, 15, 30, 45, 60 min)');
});

test('a failing RapidAPI is retried after 1, 2, 5, then 10 minutes, not every tick', async () => {
  const { svc, up, advance } = setup(5);
  up.down = true;
  await svc.schedule();                                       // 0:00 fails
  await advance(30 * MIN);                                    // retries at 1, 3, 8, 18 and 28 min
  assert.equal(up.full, 6, 'six attempts in 30 minutes instead of 360');

  up.down = false;                                            // RapidAPI recovers
  await advance(10 * MIN);                                    // next try at 38 min succeeds (3 pages)
  assert.equal(up.full, 6 + 3);
  const status = await svc.getStatus();
  assert.equal(status.schedule?.retryAt, null, 'back on the normal schedule');
});

test('RAPIDAPI_FETCH=false never calls RapidAPI, even with viewers', async () => {
  process.env.RAPIDAPI_FETCH = 'false';
  const { svc, up, advance } = setup(5);
  await svc.schedule();
  await svc.viewersChanged(1);
  await advance(30 * MIN);
  assert.equal(up.full + up.live, 0);
});
