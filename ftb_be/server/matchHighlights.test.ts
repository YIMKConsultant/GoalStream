import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isFootballHighlight, MIN_SCORE, nextCheck, playable, rankVideos, scoreVideo, searchQuery, teamPresence, tierOf, type Fixture } from './matchHighlights.js';
import { isoDurationSec, quotaDay, toVideoInfo, type VideoInfo } from './youtube.js';

// `npm test` — matching YouTube videos to finished fixtures; no network, no MySQL.

const KICKOFF = new Date('2026-10-25T15:00:00Z');
const fixture = (over: Partial<Fixture> = {}): Fixture => ({
  id: 'm0000000000000001', home: 'Arsenal', away: 'Chelsea', league: 'Premier League', kickoffAt: KICKOFF, homeScore: 2, awayScore: 1, ...over,
});
const video = (over: Partial<VideoInfo> = {}): VideoInfo => ({
  id: 'aaaaaaaaaaa', title: 'Arsenal vs Chelsea | Premier League Highlights', description: '', channelId: 'UCxxxxxxxxxxxxxxxxxxxxxx',
  channelTitle: 'NBC Sports', publishedAt: '2026-10-25T18:30:00Z', categoryId: '17', liveBroadcastContent: 'none', durationSec: 600,
  views: 250_000, privacyStatus: 'public', uploadStatus: 'processed', embeddable: true, ageRestricted: false,
  allowedCountries: null, blockedCountries: null, thumbnail: 'https://i.ytimg.com/vi/aaaaaaaaaaa/maxresdefault.jpg', ...over,
});
const none = new Set<string>();

test('only football match highlights pass the title check', () => {
  assert.ok(isFootballHighlight('Arsenal vs Chelsea | Premier League Highlights'));
  assert.ok(isFootballHighlight('REAL SOCIEDAD 3 - 2 RC DEPORTIVO | RESUMEN LALIGA EA SPORTS'));
  assert.ok(isFootballHighlight('LAFC vs. Vancouver Whitecaps | Full Match Highlights'));
  for (const t of [
    'Arsenal vs Chelsea LIVE STREAM | Premier League',
    'Arsenal vs Chelsea FIFA 26 Gameplay Highlights',
    'Arsenal vs Chelsea | EA FC 26 Simulation highlights',
    'Arsenal v Chelsea preview and prediction',
    'Arsenal vs Chelsea | Full Match Replay',
    'Arsenal vs Chelsea | Watchalong highlights',
    'Chiefs vs Bills | NFL Highlights',
    'Arsenal press conference highlights',
    'Arsenal vs Chelsea #shorts highlights',
  ]) assert.ok(!isFootballHighlight(t), t);
});

test('clubs named in full, by alias or by a distinctive word — never another club', () => {
  assert.equal(teamPresence('Manchester United', 'Man Utd 2-1 Spurs | Highlights').score, 20);
  assert.equal(teamPresence('Tottenham Hotspur', 'Man Utd 2-1 Spurs | Highlights').score, 20);
  assert.equal(teamPresence('Real Sociedad', 'Sociedad beat Deportivo | Highlights').score, 12);
  assert.equal(teamPresence('Atlético Madrid', 'Real Madrid vs Getafe | Highlights').score, 0);
  assert.equal(teamPresence('Manchester United', 'Manchester City vs Everton | Highlights').score, 0);
  assert.equal(teamPresence('Bayern München', 'BAYERN MUNICH 3-0 MAINZ').score, 20);
  // A reserve side is only matched in full; the first team is not the reserves.
  assert.equal(teamPresence('SC Poltava B', 'Poltava vs Rebel Kyiv highlights').score, 0);
  assert.equal(teamPresence('SC Poltava', 'Poltava B vs Rebel Kyiv highlights').score, 0);
  assert.equal(teamPresence('SC Poltava', 'Poltava vs Rebel Kyiv highlights').score, 20);
});

test('a fitting video scores above the bar; the wrong game does not', () => {
  const good = scoreVideo(fixture(), video({ title: 'Arsenal 2-1 Chelsea | Premier League Highlights' }), none)!;
  assert.ok(good >= MIN_SCORE, String(good));
  // The score in the title is the other way round from the result: another game.
  assert.equal(scoreVideo(fixture(), video({ title: 'Arsenal 0-3 Chelsea | Premier League Highlights' }), none), null);
  // The aggregate beside the right score is fine.
  assert.ok(scoreVideo(fixture(), video({ title: 'Arsenal 2-1 Chelsea (agg 3-3) | Highlights' }), none)! >= MIN_SCORE);
  // Only one club named.
  assert.equal(scoreVideo(fixture(), video({ title: 'Arsenal vs Spurs | Premier League Highlights' }), none), null);
  // Published before the final whistle: an older meeting or a preview.
  assert.equal(scoreVideo(fixture(), video({ publishedAt: '2026-10-25T15:30:00Z' }), none), null);
  // Women's match for the men's fixture.
  assert.equal(scoreVideo(fixture(), video({ title: 'Arsenal Women vs Chelsea Women | WSL Highlights' }), none), null);
  assert.ok(scoreVideo(fixture({ league: "Women's Super League" }), video({ title: 'Arsenal Women vs Chelsea Women | WSL Highlights' }), none)! >= MIN_SCORE);
});

test('only videos that play embedded, and are not games, are ever kept', () => {
  assert.ok(playable(video()));
  assert.ok(!playable(video({ embeddable: false })));
  assert.ok(!playable(video({ privacyStatus: 'unlisted' })));
  assert.ok(!playable(video({ uploadStatus: 'uploaded' })));
  assert.ok(!playable(video({ ageRestricted: true })));
  assert.ok(!playable(video({ liveBroadcastContent: 'live' })));
  assert.ok(!playable(video({ durationSec: 45 })));         // a Short
  assert.ok(!playable(video({ durationSec: 2 * 3600 })));   // a full match
  assert.ok(!playable(video({ categoryId: '20' })));        // Gaming
});

test('the trusted channel and the right score win', () => {
  const trusted = new Set(['UCtrustedxxxxxxxxxxxxxxx']);
  const ranked = rankVideos(fixture(), [
    video({ id: 'bbbbbbbbbbb', channelTitle: 'Random Fan', views: 900, title: 'Arsenal vs Chelsea highlights' }),
    video({ id: 'ccccccccccc', channelId: 'UCtrustedxxxxxxxxxxxxxxx', title: 'Arsenal 2-1 Chelsea | Premier League Highlights' }),
    video({ id: 'ddddddddddd', title: 'Arsenal vs Chelsea | eFootball highlights' }),
  ], trusted);
  assert.equal(ranked[0].v.id, 'ccccccccccc');
  assert.ok(!ranked.some((r) => r.v.id === 'ddddddddddd'));
});

test('tiers and the search schedule', () => {
  assert.equal(tierOf('Premier League'), 1);
  assert.equal(tierOf('UEFA Champions League'), 1);
  assert.equal(tierOf('Championship'), 2);
  assert.equal(tierOf('Tercera Federación'), 3);
  assert.equal(tierOf('Spanish U19 League'), 3);
  assert.equal(tierOf('Ukraine Second Division', 'Rebel Kyiv', 'SC Poltava B'), 3);
  const end = new Date('2026-10-25T17:00:00Z');
  assert.equal(nextCheck(end, 1, 0)!.toISOString(), '2026-10-25T18:00:00.000Z');
  assert.equal(nextCheck(end, 3, 2), null);
  assert.equal(searchQuery(fixture({ home: 'Arsenal FC', away: 'Chelsea FC' }), 1), 'Arsenal vs Chelsea highlights Premier League');
  assert.equal(searchQuery(fixture({ league: 'Segunda División' }), 2), 'Arsenal vs Chelsea highlights');
});

test('YouTube answers read', () => {
  assert.equal(isoDurationSec('PT9M58S'), 598);
  assert.equal(isoDurationSec('PT1H2M3S'), 3723);
  assert.equal(isoDurationSec('P0D'), 0);
  assert.equal(quotaDay(new Date('2026-10-27T06:59:00Z')), '2026-10-26');   // still the 26th in Los Angeles
  const v = toVideoInfo({
    id: 'eeeeeeeeeee',
    snippet: { title: 'T', channelId: 'UC1', channelTitle: 'C', publishedAt: '2026-10-25T18:00:00Z', categoryId: '17', liveBroadcastContent: 'none',
      thumbnails: { high: { url: 'https://i.ytimg.com/vi/eeeeeeeeeee/hqdefault.jpg' } } },
    contentDetails: { duration: 'PT10M', regionRestriction: { blocked: ['US', 'xx'] }, contentRating: {} },
    status: { uploadStatus: 'processed', privacyStatus: 'public', embeddable: true },
    statistics: { viewCount: '1234' },
  })!;
  assert.equal(v.durationSec, 600);
  assert.equal(v.views, 1234);
  assert.deepEqual(v.blockedCountries, ['US']);
  assert.equal(v.allowedCountries, null);
  assert.equal(v.thumbnail, 'https://i.ytimg.com/vi/eeeeeeeeeee/hqdefault.jpg');
});
