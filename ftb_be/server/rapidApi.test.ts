import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveClock, mergeDuplicates } from './rapidApi.js';
import type { Match, MatchStatus } from './types.js';

function fixture(id: string, home: string, away: string, kickoff: string, extra: Partial<Match> = {}): Match {
  return {
    id,
    league: { id: 'x', name: 'X', code: 'X', logo: '', country: 'International' },
    homeTeam: { id: home, name: home, shortName: 'H', logo: '' },
    awayTeam: { id: away, name: away, shortName: 'A', logo: '' },
    homeScore: 0,
    awayScore: 0,
    status: 'UPCOMING' as MatchStatus,
    startTime: kickoff,
    venue: 'TBA',
    streams: [],
    ...extra,
  };
}

const stream = (url: string) => ({ id: url, name: url, server: '', quality: 'Auto' as const, language: 'English', url, isHls: true, status: 'online' as const });

test('the same match listed twice by different sources becomes one fixture', () => {
  const aliases = new Map<string, string>();
  const out = mergeDuplicates([
    fixture('m2', 'Avaí FC', 'Ceara', '2026-10-03T14:00:00Z', { status: 'LIVE', homeScore: 1, streams: [stream('a'), stream('b'), stream('d')] }),
    fixture('m1', 'Avai', 'Ceará', '2026-10-03T15:00:00Z', { status: 'LIVE', homeScore: 2, awayScore: 1, streams: [stream('b'), stream('c')] }),
    fixture('m3', 'Manchester City Women', 'Arsenal Women', '2026-10-04T15:30:00Z'),
    fixture('m4', 'Manchester City (W)', 'Arsenal (W)', '2026-10-04T15:30:00Z'),
  ], aliases);
  assert.equal(out.length, 2);
  const avai = out.find(m => m.id === 'm1')!;
  assert.equal(avai.homeTeam.name, 'Avaí FC', 'names come from the listing with the most streams');
  assert.deepEqual([avai.homeScore, avai.awayScore], [2, 1], 'the most up-to-date score wins');
  assert.deepEqual(avai.streams.map(s => s.url), ['a', 'b', 'd', 'c']);
  assert.equal(aliases.get('m2'), 'm1');
  assert.equal(aliases.get('m4'), 'm3');
});

test('a live listing outranks an upcoming one for the same match', () => {
  const out = mergeDuplicates([
    fixture('a', 'Boston Utd', 'Yeovil', '2026-10-03T15:00:00Z'),
    fixture('b', 'Boston United', 'Yeovil Town', '2026-10-03T15:00:00Z', { status: 'LIVE', awayScore: 1 }),
  ], new Map());
  assert.equal(out.length, 1);
  assert.equal(out[0].status, 'LIVE');
  assert.equal(out[0].awayScore, 1);
});

test('a short club prefix one source leaves out still matches', () => {
  const out = mergeDuplicates([
    fixture('a', 'VfB Stuttgart Women', 'Union Berlin Women', '2026-10-04T14:00:00Z', { status: 'LIVE' }),
    fixture('b', 'Stuttgart W', 'Union Berlin W', '2026-10-04T15:00:00Z', { status: 'LIVE' }),
    fixture('c', 'Real Madrid', 'Getafe', '2026-10-04T15:00:00Z'),
    fixture('d', 'Madrid', 'Getafe', '2026-10-04T15:00:00Z'),
  ], new Map());
  assert.equal(out.length, 3);
});

test('different sides and different days stay apart', () => {
  const out = mergeDuplicates([
    fixture('a', 'Karlovy Vary', 'Sparta', '2026-10-04T08:00:00Z'),
    fixture('b', 'Karlovy Vary B', 'Sparta', '2026-10-04T08:00:00Z'),
    fixture('c', 'Espanyol', 'Alaves', '2026-10-04T08:00:00Z'),
    fixture('d', 'Espanyol W', 'Alaves W', '2026-10-04T08:00:00Z'),
    fixture('e', 'Espanyol', 'Alaves', '2026-10-11T08:00:00Z'),
  ], new Map());
  assert.equal(out.length, 5);
});

test('the live clock is worked out from kickoff at read time', () => {
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const live = (min: number, extra: Partial<Match> = {}) => liveClock(fixture('x', 'A', 'B', ago(min), { status: 'LIVE', ...extra }));
  assert.equal(live(30).minute, 30);
  assert.equal(live(47).minute, 45);
  assert.equal(live(55).status, 'HT');
  assert.equal(live(70).minute, 52);
  assert.equal(live(120).minute, 90);
  assert.equal(live(300).status, 'FINISHED');
  assert.equal(live(55, { minute: 50 }).minute, 50, 'a minute the feed sent wins');
  assert.equal(liveClock(fixture('x', 'A', 'B', ago(30))).minute, undefined, 'upcoming has no clock');
});
