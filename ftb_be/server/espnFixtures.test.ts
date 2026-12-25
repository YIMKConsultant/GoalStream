import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leagueName, parseScoreboard, scoreboardDays } from './espnFixtures.js';
import { weekAheadMatches } from './rapidApi.js';
import type { Match } from './types.js';

// `npm test` — the week ahead from ESPN's scoreboard; no network.

const NOW = Date.parse('2026-10-27T12:00:00Z');

const event = (id: string, note: string, home: string, away: string, date: string, state = 'pre', name = 'STATUS_SCHEDULED') => ({
  id, date, uid: `s:600~l:700~e:${id}`,
  competitions: [{
    startDate: date, altGameNote: note,
    status: { type: { state, name } },
    venue: { fullName: 'Anfield' },
    competitors: [
      { homeAway: 'home', team: { displayName: home, abbreviation: home.slice(0, 3).toUpperCase(), logo: `https://a.espncdn.com/${home}.png` } },
      { homeAway: 'away', team: { displayName: away, abbreviation: away.slice(0, 3).toUpperCase(), logo: '' } },
    ],
  }],
});

test('only competitions GoalStream lists, under the names it knows', () => {
  assert.equal(leagueName('English Premier League'), 'English Premier League');
  assert.equal(leagueName('AFC Champions League Two, Group F'), 'AFC Champions League Two');
  for (const espn of ['Argentine LPF', 'Chilean Primera', 'Liga AUF Uruguaya', 'Paraguayan Primera', 'Salvadoran Primera',
    'LigaPro Ecuador', 'Bolivian Liga Profesional', 'Liga FPD', 'Russian Premier']) {
    assert.ok(leagueName(espn), `${espn} should map to a listed league`);
  }
  for (const espn of ['NCAAM Soccer', "Women's Europa Cup, Round of 16", 'WSL Players Cup, League Phase', 'Guatemalan Liga Nacional', 'International Friendly']) {
    assert.equal(leagueName(espn), null, espn);
  }
});

test('scheduled games that have not started, nothing else', () => {
  const fixtures = parseScoreboard({ events: [
    event('1', 'English Premier League', 'Liverpool', 'Arsenal', '2026-11-01T16:30Z'),
    event('2', 'English Premier League', 'Chelsea', 'Everton', '2026-11-01T14:00Z', 'post', 'STATUS_FULL_TIME'),
    event('3', 'English Premier League', 'Fulham', 'Spurs', '2026-11-01T14:00Z', 'pre', 'STATUS_POSTPONED'),
    event('4', 'English Premier League', 'Wolves', 'Leeds', '2026-10-27T10:00Z'),   // kicked off already
    event('5', 'NCAAW Soccer', 'Duke', 'UNC', '2026-11-01T18:00Z'),
    event('6', 'UEFA Champions League', 'TBD', 'Real Madrid', '2026-11-04T20:00Z'),
  ] }, NOW);
  assert.deepEqual(fixtures.map((f) => f.id), ['1']);
  assert.deepEqual(fixtures[0], {
    id: '1', league: 'English Premier League', startTime: '2026-11-01T16:30:00.000Z', venue: 'Anfield',
    home: { name: 'Liverpool', abbreviation: 'LIV', logo: 'https://a.espncdn.com/Liverpool.png' },
    away: { name: 'Arsenal', abbreviation: 'ARS', logo: '' },
  });
  assert.deepEqual(parseScoreboard({ nothing: true }, NOW), []);
});

test('a day either side of the week, as ESPN dates', () => {
  const days = scoreboardDays(NOW);
  assert.equal(days.length, 9);
  assert.equal(days[0], '20261026');
  assert.equal(days[8], '20261103');
});

test('the feed listing of the same game wins; the ESPN id stays a working alias', () => {
  const [liverpool, spurs] = parseScoreboard({ events: [
    event('1', 'English Premier League', 'Liverpool', 'Arsenal', '2026-11-01T16:30Z'),
    event('2', 'English Premier League', 'Tottenham Hotspur', 'Brighton & Hove Albion', '2026-11-01T14:00Z'),
  ] }, NOW);
  const feed = {
    id: 'mfeed000000000001', league: { id: 'premier-league', name: 'Premier League', code: 'EPL', logo: '', country: 'England' },
    homeTeam: { id: 'tottenham', name: 'Tottenham', shortName: 'TOT', logo: '' }, awayTeam: { id: 'brighton', name: 'Brighton', shortName: 'BRI', logo: '' },
    homeScore: 0, awayScore: 0, status: 'UPCOMING', startTime: '2026-11-01T14:00:00.000Z', venue: 'TBA', streams: [],
  } as Match;
  const aliases = new Map<string, string>();
  const out = weekAheadMatches([feed], [liverpool, spurs], aliases);
  assert.equal(out.length, 1);
  const [m] = out;
  assert.match(m.id, /^m[0-9a-f]{16}$/);
  assert.equal(m.league.id, 'premier-league');
  assert.equal(m.homeTeam.name, 'Liverpool');
  assert.equal(m.homeTeam.shortName, 'LIV');
  assert.equal(m.status, 'UPCOMING');
  assert.deepEqual(m.streams, []);
  assert.deepEqual([...aliases.values()], ['mfeed000000000001']);
});
