import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agoToDate, allowedCountries, channelList, cleanTitle, competitionOf, embedVerdict, pairingsOf, parseBrowse, parseChannelFeed, sameMatch, weekOf } from './highlights.js';

// `npm test` — highlight feeds, competitions and de-duplication; no network.

const entry = (id: string, title: string, published: string) => `<entry>
  <id>yt:video:${id}</id><yt:videoId>${id}</yt:videoId><title>${title}</title>
  <published>${published}</published></entry>`;

const FEED = `<feed><author><name>CBS Sports Golazo</name></author>
${entry('aaaaaaaaaaa', 'Lazio vs. Monza: Extended Highlights | Serie A | CBS Golazo', '2026-10-10T20:00:00+00:00')}
${entry('bbbbbbbbbbb', 'Press conference: Inzaghi before Roma', '2026-10-10T10:00:00+00:00')}
${entry('ccccccccccc', 'Chiefs vs. Bills | NFL Highlights', '2026-10-10T10:00:00+00:00')}
${entry('ddddddddddd', 'Goal of the month &amp; more #shorts highlights', '2026-10-10T10:00:00+00:00')}
</feed>`;

test('keeps only football match highlights from a channel feed', () => {
  const items = parseChannelFeed(FEED, '');
  assert.equal(items.length, 1);
  const [h] = items;
  assert.equal(h.id, 'aaaaaaaaaaa');
  assert.equal(h.channel, 'CBS Sports Golazo');
  assert.equal(h.competition, 'Serie A');
  assert.match(h.logo, /leagues\/135\.png$/);
  assert.equal(h.thumbnail, 'https://i.ytimg.com/vi/aaaaaaaaaaa/maxresdefault.jpg');
  assert.equal(h.embedUrl, 'https://www.youtube-nocookie.com/embed/aaaaaaaaaaa');
  assert.equal(h.embeddable, null);  // not checked yet
  assert.equal(h.publishedAt, '2026-10-10T20:00:00.000Z');
});

test('competition from the title, else the channel', () => {
  assert.equal(competitionOf('REAL SOCIEDAD 3 - 2 RC DEPORTIVO | RESUMEN LALIGA EA SPORTS', '').name, 'La Liga');
  assert.equal(competitionOf('Southampton 1-0 Portsmouth | EFL Highlights', '').name, 'EFL');
  assert.match(competitionOf('Southampton 1-0 Portsmouth | EFL Highlights', '').logo, /English_Football_League_Logo/);
  assert.deepEqual(competitionOf('Leeds 2-1 Burnley | Championship Highlights', ''), { name: 'Championship', logo: 'https://media.api-sports.io/football/leagues/40.png' });
  assert.equal(competitionOf('Hearts v Rangers | Scottish Championship', '').name, 'Scottish Championship');
  assert.equal(competitionOf('Chelsea 3-0 Barrow | Carabao Cup Highlights', '').name, 'Carabao Cup');
  for (const [title, id] of [['FA Cup Highlights', 45], ['Copa del Rey | Resumen', 143], ['Coppa Italia highlights', 137], ['DFB-Pokal Highlights', 81]] as const) {
    assert.equal(competitionOf(title, '').logo, `https://media.api-sports.io/football/leagues/${id}.png`);
  }
  assert.equal(competitionOf('LAFC vs. Vancouver Whitecaps | Full Match Highlights', 'MLS').name, 'MLS');
  assert.equal(competitionOf('Brentford v Fulham highlights', 'Some Channel').name, 'Some Channel');
});

test('the same match from two channels, however each titles it', () => {
  assert.deepEqual(pairingsOf('Lazio vs. Monza: Extended Highlights | Serie A | CBS Golazo'), [['lazio', 'monza']]);
  assert.deepEqual(pairingsOf('REAL SOCIEDAD 3 - 2 RC DEPORTIVO | RESUMEN LALIGA EA SPORTS'), [['real sociedad', 'deportivo']]);
  assert.ok(sameMatch('Lazio vs. Monza: Extended Highlights | Serie A', 'Gattuso Resta in Testa! | LAZIO-MONZA | HIGHLIGHTS'));
  assert.ok(sameMatch('RED CARD DRAMA ‼️ Real Madrid vs. Villarreal | LALIGA Highlights | ESPN FC', 'REAL MADRID 1 - 0 VILLARREAL CF | RESUMEN LALIGA EA SPORTS'));
  assert.ok(sameMatch('LIONEL MESSI BRACE Inter Miami vs. DC United | MLS Highlights', 'Inter Miami CF vs. D.C. United | Full Match Highlights'));
  assert.ok(sameMatch('Como v. Roma (En Español) | SERIE A HIGHLIGHTS', 'Como Halt Ten-Men Roma | COMO-ROMA | HIGHLIGHTS'));
  assert.ok(!sameMatch('Inter Miami vs. DC United | MLS Highlights', 'Inter vs. Parma | Serie A Highlights'));
  assert.ok(!sameMatch('Hearts 5-0 St Mirren | SPFL Highlights', 'Best saves of the season'));
});

test('a week, newest first, one listing per match (earlier channel wins)', () => {
  const now = Date.parse('2026-10-12T12:00:00Z');
  const h = (id: string, title: string, publishedAt: string, channelId: string,
    embeddable: boolean | null = true, countries: string[] | null = null) => ({
    id, title, publishedAt, channelId, competition: 'Serie A', logo: '', channel: channelId,
    thumbnail: '', thumbnailFallback: '', url: '', embedUrl: '', embeddable, countries,
  });
  const items = [
    h('golazo', 'Lazio vs. Monza: Extended Highlights', '2026-10-10T22:00:00Z', 'UCgolazo'),
    h('seriea', 'LAZIO-MONZA | HIGHLIGHTS', '2026-10-10T21:00:00Z', 'UCseriea'),
    h('old', 'Roma vs. Inter: Highlights', '2026-10-01T21:00:00Z', 'UCseriea'),
    h('lecce', 'LECCE-BOLOGNA | HIGHLIGHTS', '2026-10-11T21:00:00Z', 'UCseriea'),
  ];
  const week = weekOf(items, ['UCseriea', 'UCgolazo'], null, now);
  assert.deepEqual(week.map((x) => x.id), ['lecce', 'seriea']);
  assert.equal('channelId' in week[0], false);
  assert.equal('countries' in week[0], false);
});

test('a viewer only gets what plays here, in their country; a blocked video is never listed', () => {
  const now = Date.parse('2026-10-12T12:00:00Z');
  const h = (id: string, title: string, channelId: string, embeddable: boolean | null, countries: string[] | null) => ({
    id, title, publishedAt: '2026-10-11T20:00:00Z', channelId, competition: 'La Liga', logo: '', channel: channelId,
    thumbnail: '', thumbnailFallback: '', url: '', embedUrl: '', embeddable, countries,
  });
  const items = [
    h('laliga', 'REAL MADRID 1 - 0 VILLARREAL CF | RESUMEN', 'UClaliga', false, null),
    h('espn', 'Real Madrid vs. Villarreal | LALIGA Highlights', 'UCespn', true, ['US']),
    h('sky', 'Rotherham 1-4 Gillingham | EFL Highlights', 'UCsky', null, ['GB', 'IE']),
  ];
  const order = ['UClaliga', 'UCsky', 'UCespn'];
  // In the US: ESPN's embeddable copy, never LaLiga's (YouTube only); no UK-only clip.
  assert.deepEqual(weekOf(items, order, 'US', now).map((x) => x.id), ['espn']);
  // In Myanmar: ESPN's copy is US-only and LaLiga's cannot play here, so nothing.
  assert.deepEqual(weekOf(items, order, 'MM', now).map((x) => x.id), []);
  // A copy known to play embedded beats one not checked yet, even from a later channel.
  const unchecked = h('golazo', 'Real Madrid v Villarreal | Highlights', 'UCgolazo', null, null);
  assert.deepEqual(weekOf([unchecked, items[1]], ['UCgolazo', 'UCespn'], 'US', now).map((x) => x.id), ['espn']);
  // Country unknown (a local address): nothing filtered.
  assert.deepEqual(weekOf(items, order, null, now).map((x) => x.id).sort(), ['espn', 'sky']);
});

test('embed checks read YouTube\'s embed page and player data', () => {
  const ok = '<script>var x = "{\\"previewPlayabilityStatus\\":{\\"status\\":\\"OK\\",\\"playableInEmbed\\":true}}"</script>';
  assert.equal(embedVerdict(ok), true);
  const blocked = '{"previewPlayabilityStatus":{"status":"UNPLAYABLE","reason":"Video unavailable","errorScreen":"This video contains content from LaLiga, who has blocked it from display on this website or application"}}';
  assert.equal(embedVerdict(blocked), false);
  const geo = '{"previewPlayabilityStatus":{"status":"UNPLAYABLE","reason":"Video unavailable","errorScreen":"The uploader has not made this video available in your country"}}';
  assert.equal(embedVerdict(geo), null);
  assert.deepEqual(allowedCountries({ microformat: { playerMicroformatRenderer: { availableCountries: ['GB', 'IE', 'x'] } } }), ['GB', 'IE']);
  assert.equal(allowedCountries({}), null);
});

test('channel setting: ids with optional names, junk dropped', () => {
  assert.deepEqual(channelList('UCTv-XvfzLX3i4IGWAm4sbmA:LaLiga, nonsense UCBJeMCIeLQos7wacox4hmLQ'), [
    { id: 'UCTv-XvfzLX3i4IGWAm4sbmA', label: 'LaLiga' },
    { id: 'UCBJeMCIeLQos7wacox4hmLQ', label: '' },
  ]);
  assert.equal(channelList('UCET00YnetHT7tOpu12v8jxg:CBS_Sports_Golazo')[0].label, 'CBS Sports Golazo');
});

test('titles lose the poster and date', () => {
  assert.equal(cleanTitle('Hull City v. Everton | PREMIER LEAGUE HIGHLIGHTS | 10/11/2026 | NBC Sports', 'NBC Sports'), 'Hull City v. Everton | PREMIER LEAGUE HIGHLIGHTS');
  assert.equal(cleanTitle('Lazio vs. Monza: Extended Highlights | Serie A | CBS Golazo', 'CBS Sports Golazo'), 'Lazio vs. Monza: Extended Highlights | Serie A');
  assert.equal(cleanTitle('MLS | Highlights', 'MLS'), 'MLS | Highlights');
});

test('when the feed fails: highlights from YouTube\'s browse API, dated from "… ago"', () => {
  const now = Date.parse('2026-10-24T12:00:00Z');
  const lockup = (id: string, title: string, ago: string) => ({ lockupViewModel: {
    contentId: id, contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
    metadata: { lockupMetadataViewModel: { title: { content: title }, metadata: { contentMetadataViewModel: { metadataRows: [
      { metadataParts: [{ text: { content: 'CBS Sports Golazo' } }] },
      { metadataParts: [{ text: { content: '12K views' } }, { text: { content: ago } }] },
    ] } } } },
  } });
  const data = { contents: { items: [
    lockup('aaaaaaaaaaa', 'Lazio vs. Monza: Extended Highlights | Serie A', '3 hours ago'),
    lockup('bbbbbbbbbbb', 'Press conference: Inzaghi before Roma', '1 hour ago'),
    lockup('ccccccccccc', 'Como vs. Roma: Highlights | Serie A', 'Streamed 2 days ago'),
  ] } };
  const items = parseBrowse(data, '', now);
  assert.deepEqual(items.map((h) => h.id), ['aaaaaaaaaaa', 'ccccccccccc']);
  assert.equal(items[0].channel, 'CBS Sports Golazo');
  assert.equal(items[0].competition, 'Serie A');
  assert.equal(items[0].publishedAt, '2026-10-24T09:00:00.000Z');
  assert.equal(items[1].publishedAt, '2026-10-22T12:00:00.000Z');
  assert.equal(agoToDate('12K views', now), null);
});
