import { test } from 'node:test';
import assert from 'node:assert/strict';
import { popularity } from './popularity.js';

const m = (leagueId: string, leagueName: string, home = 'Arsenal', away = 'Chelsea') =>
  ({ league: { id: leagueId, name: leagueName }, homeTeam: { name: home }, awayTeam: { name: away } });

test('big competitions rank above small ones, viewers above both', () => {
  const epl = popularity(m('premier-league', 'Premier League'), 0, 1);
  const lowerTier = popularity(m('english-league-two', 'English League Two'), 0, 1);
  const obscure = popularity(m('rus-d3b', 'RUS D3B'), 0, 1);
  assert.ok(epl > lowerTier && lowerTier > obscure);
  assert.ok(popularity(m('rus-d3b', 'RUS D3B'), 30, 1) > epl, 'a match people are watching rises to the top');
});

test("women's and youth matches filed under a senior league rank below it", () => {
  const men = popularity(m('premier-league', 'Premier League'), 0, 1);
  assert.ok(popularity(m('premier-league', 'Premier League', 'Aston Villa Nữ', 'Crystal Palace Nữ'), 0, 1) < men);
  assert.ok(popularity(m('premier-league', 'Premier League', 'Arsenal W', 'Chelsea W'), 0, 1) < men);
  assert.ok(popularity(m('x', 'International Friendly', 'Germany U17', 'England U17'), 0, 1) < popularity(m('x', 'International Friendly', 'Germany', 'England'), 0, 1));
});
