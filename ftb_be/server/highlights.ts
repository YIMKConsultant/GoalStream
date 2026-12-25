import fs from 'fs';
import path from 'path';
import * as settings from './settingsStore.js';
import { decodeEntities } from './news.js';
import { CATALOG_LOGOS, DOMESTIC_LEAGUES } from './leagueLogos.js';

/**
 * Match highlights from the last seven days, for the Highlights page (website
 * and app), gathered from the public video feeds of official football
 * channels on YouTube — the leagues' own and their broadcasters'. The fixtures
 * API carries no video.
 *
 * The channels are a setting (HIGHLIGHT_CHANNELS). A channel's feed lists only
 * its 15 latest long-form uploads — a day or two on a busy channel — so every
 * highlight seen is kept in a rolling archive on disk and dropped after seven
 * days; refreshing every REFRESH_MS keeps the week complete. Only videos whose
 * title says they are highlights are kept, and the same match from two
 * channels is listed once (the first channel in the setting wins).
 *
 * Videos play inside GoalStream — in YouTube's embedded player on the website
 * and in the app — never by sending the viewer off to YouTube; nothing is
 * downloaded or re-hosted.
 *
 * Finished fixtures get their own highlight too, found with the YouTube Data
 * API and kept in MySQL (server/matchHighlights.ts). Those are listed here
 * alongside the channel feeds and win over a feed copy of the same match.
 *
 * Not every video can play everywhere, so each new one is checked
 * (checkVideo) before it is listed:
 *   - the countries its owner allows — a viewer outside them never sees it
 *     (Sky's EFL clips are UK and Ireland only);
 *   - whether it may play embedded on another site — LaLiga forbids that, and
 *     such videos are never listed (another channel's copy of the same match
 *     is, when there is one). A video whose check was inconclusive is checked
 *     again on later refreshes.
 */

export interface Highlight {
  id: string;            // the YouTube video id
  title: string;
  competition: string;
  /** The competition's logo, '' when GoalStream has none. */
  logo: string;
  channel: string;
  publishedAt: string;
  thumbnail: string;     // 1280×720 when the video has one…
  thumbnailFallback: string;  // …else this 480×360 one
  /** youtube.com/watch — kept for app versions before the in-app player; current clients never open it. */
  url: string;
  embedUrl: string;      // youtube-nocookie.com/embed (privacy-enhanced: no cookies until play)
  /** true: checked, plays embedded. null: not known yet. (Videos that cannot play embedded are never listed.) */
  embeddable: boolean | null;
  /** The fixture it shows, when it was matched to one (server/matchHighlights.ts). */
  matchId?: string;
}

export interface Stored extends Highlight {
  channelId: string;
  /** Two-letter codes of the countries it plays in; null = everywhere / not known. */
  countries: string[] | null;
  /** Countries it never plays in; null = none / not known. */
  blocked?: string[] | null;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const REFRESH_MS = 20 * 60 * 1000;
const SAME_MATCH_MS = 2 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10_000;
const ARCHIVE = path.join(process.cwd(), '.cache', 'highlights-v2.json');
const CHECK_CONCURRENCY = 4;
const FIRST_RUN_WAIT_MS = 12_000;
const SITE_REFERER = 'https://goalstream.pro/';

// A highlight, by its title. Excluded: Shorts, press conferences, previews…
export const IS_HIGHLIGHT = /highlight|resumen|r[ée]sum[ée]|sintesi|zusammenfassung|melhores momentos|samenvatting/i;
export const NOT_A_MATCH = /#shorts?\b|press conference|preview|reaction|interview|podcast|training|behind the scenes|top \d+|best of|compilation|skills/i;
// Broadcasters' channels carry other sports too.
export const OTHER_SPORT = /\b(nfl|nba|wnba|nhl|mlb|ncaa|college football|golf|pga|nascar|indycar|f1|formula 1|rugby|cricket|tennis|cycling|tour de france|horse racing|kentucky derby|lacrosse|boxing|ufc|olympics?|hockey|baseball|basketball)\b/i;

/** "UC…" or "UC…:Label", comma- or space-separated. */
export function channelList(value = settings.get('HIGHLIGHT_CHANNELS')) {
  return value.split(/[\s,]+/).map((v) => v.trim()).filter(Boolean).map((v) => {
    const [id, ...label] = v.split(':');
    return { id, label: label.join(':').replace(/_/g, ' ') };
  }).filter((c) => /^UC[\w-]{22}$/.test(c.id));
}

// ── The competition, from the title or the channel ────────────────────────

// Cups outside the catalog and DOMESTIC_LEAGUES: API-Sports' public league
// images (the EFL's from Wikimedia), each checked by eye against its competition.
const api = (id: number) => `https://media.api-sports.io/football/leagues/${id}.png`;
const EFL_LOGO = 'https://upload.wikimedia.org/wikipedia/en/thumb/c/cb/English_Football_League_Logo.svg/250px-English_Football_League_Logo.svg.png';

const COMPETITIONS: { match: RegExp; name: string; logoId?: string; logo?: string }[] = [
  { match: /champions league|\bucl\b/i, name: 'UEFA Champions League', logoId: 'uefa-champions-league' },
  { match: /europa league|\buel\b/i, name: 'UEFA Europa League', logoId: 'uefa-europa-league' },
  { match: /conference league|\buecl\b/i, name: 'UEFA Conference League', logoId: 'uefa-conference-league' },
  { match: /nations league/i, name: 'UEFA Nations League', logoId: 'uefa-nations-league' },
  { match: /world cup qualif|wcq/i, name: 'World Cup Qualifiers', logoId: 'fifa-world-cup' },
  { match: /premier league/i, name: 'Premier League', logoId: 'premier-league' },
  { match: /la ?liga/i, name: 'La Liga', logoId: 'la-liga' },
  { match: /serie a/i, name: 'Serie A', logoId: 'serie-a' },
  { match: /2\. bundesliga/i, name: '2. Bundesliga', logo: api(79) },
  { match: /bundesliga/i, name: 'Bundesliga', logoId: 'bundesliga' },
  { match: /ligue 1/i, name: 'Ligue 1', logoId: 'ligue-1' },
  { match: /\bmls\b|major league soccer/i, name: 'MLS', logoId: 'mls' },
  { match: /scottish championship/i, name: 'Scottish Championship', logo: api(180) },
  { match: /carabao|league cup/i, name: 'Carabao Cup', logo: api(48) },
  { match: /league one/i, name: 'League One', logo: api(41) },
  { match: /league two/i, name: 'League Two', logo: api(42) },
  { match: /championship/i, name: 'Championship', logo: api(40) },
  { match: /\befl\b/i, name: 'EFL', logo: EFL_LOGO },
  { match: /scottish|spfl|premiership/i, name: 'Scottish Premiership', logoId: 'scottish-premiership' },
  { match: /s[üu]per lig/i, name: 'Süper Lig', logoId: 'super-lig' },
  { match: /eredivisie/i, name: 'Eredivisie', logoId: 'eredivisie' },
  { match: /liga portugal|primeira liga/i, name: 'Primeira Liga', logoId: 'primeira-liga' },
  { match: /liga mx/i, name: 'Liga MX', logoId: 'liga-mx' },
  { match: /saudi|roshn/i, name: 'Saudi Pro League', logoId: 'saudi-pro-league' },
  { match: /fa cup/i, name: 'FA Cup', logo: api(45) },
  { match: /copa del rey/i, name: 'Copa del Rey', logo: api(143) },
  { match: /coppa italia/i, name: 'Coppa Italia', logo: api(137) },
  { match: /dfb[- ]pokal/i, name: 'DFB-Pokal', logo: api(81) },
  { match: /libertadores/i, name: 'Copa Libertadores', logoId: 'copa-libertadores' },
  { match: /friendly|friendlies/i, name: 'Friendlies' },
];

export function competitionOf(title: string, channelLabel: string): { name: string; logo: string } {
  const hit = COMPETITIONS.find((c) => c.match.test(title)) ?? COMPETITIONS.find((c) => channelLabel && c.match.test(channelLabel));
  if (hit) return { name: hit.name, logo: hit.logo ?? (hit.logoId ? CATALOG_LOGOS[hit.logoId] : DOMESTIC_LEAGUES.find((d) => d.name === hit.name)?.logo) ?? '' };
  return { name: channelLabel || 'Football', logo: '' };
}

// ── One match, however a channel titles it ────────────────────────────────

/** "RC Deportivo" → "deportivo"; "D.C. United" → "dc united"; "(En Español)" dropped. */
export const clubKey = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\([^)]*\)/g, ' ')
  .replace(/\b([a-z])\.\s?(?=[a-z]\b)/g, '$1')
  .replace(/\b(fc|cf|afc|sc|ac|ssc|rc|cd|ud|vfl|vfb|tsg|sv|the)\b/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Every pairing of two clubs a title could be naming: "Lazio vs. Monza",
 * "COMO-ROMA", "Real Madrid 1-0 Villarreal", "REAL SOCIEDAD 3 - 2 RC DEPORTIVO".
 */
export function pairingsOf(title: string): [string, string][] {
  const out: [string, string][] = [];
  for (const seg of title.split(/\s[|:–—]\s|:\s/)) {
    if (IS_HIGHLIGHT.test(seg) && !/\bvs?\.?\s/i.test(seg)) continue;
    const m = seg.match(/^(.+?)\s+(?:vs?\.?|\d+\s*[-–]\s*\d+|[-–])\s+(.+)$/i) ?? seg.match(/^([^\s-][^-]*?)-([^-]+)$/);
    if (!m) continue;
    const [x, y] = [clubKey(m[1]), clubKey(m[2])];
    if (x && y) out.push([x, y]);
  }
  return out;
}

// One club named two ways: equal, or one name wrapped in more words
// ("red card drama real madrid" / "real madrid", "inter miami" / "inter miami cf").
const sameClub = (x: string, y: string) => {
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 3 && (long === short || long.startsWith(`${short} `) || long.endsWith(` ${short}`));
};

/** Whether two highlight titles name the same two clubs. */
export function sameMatch(a: string, b: string): boolean {
  const pb = pairingsOf(b);
  return pairingsOf(a).some(([x1, y1]) => pb.some(([x2, y2]) => sameClub(x1, x2) && sameClub(y1, y2)));
}

// ── The feed ───────────────────────────────────────────────────────────────

/**
 * A title without the parts that only say who posted it or when:
 * "Hull City v. Everton | PREMIER LEAGUE HIGHLIGHTS | 10/11/2026 | NBC Sports"
 * → "Hull City v. Everton | PREMIER LEAGUE HIGHLIGHTS".
 */
export function cleanTitle(title: string, channel: string): string {
  const noise = (seg: string) =>
    /^(nbc sports|espn fc|cbs (sports )?golazo|sky sports( football)?|\d{1,2}\/\d{1,2}\/\d{2,4})$/i.test(seg) ||
    (channel !== '' && seg.toLowerCase() === channel.toLowerCase());
  const parts = title.split(/\s+\|\s+/);
  const kept = parts.filter((p, i) => i === 0 || !noise(p.trim()));
  return kept.join(' | ');
}

/** One video, when its title says it is a football match's highlights; else null. */
function toHighlight(id: string | undefined, title: string, publishedAt: Date | null, channel: string, channelLabel: string): Highlight | null {
  if (!id || !title || !publishedAt || Number.isNaN(publishedAt.getTime())) return null;
  if (!IS_HIGHLIGHT.test(title) || NOT_A_MATCH.test(title) || OTHER_SPORT.test(title)) return null;
  const competition = competitionOf(title, channelLabel);
  return {
    id,
    title: cleanTitle(title, channel),
    competition: competition.name,
    logo: competition.logo,
    channel: channel || 'YouTube',
    publishedAt: publishedAt.toISOString(),
    thumbnail: `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`,
    thumbnailFallback: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    url: `https://www.youtube.com/watch?v=${id}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
    embeddable: null,
  };
}

/** The highlights in one channel's feed (YouTube's Atom). */
export function parseChannelFeed(xml: string, channelLabel: string): Highlight[] {
  const channel = channelLabel || decodeEntities(xml.match(/<author>\s*<name>([^<]*)<\/name>/)?.[1] ?? '').trim();
  const out: Highlight[] = [];
  for (const entry of xml.split('<entry>').slice(1)) {
    const id = entry.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1];
    const title = decodeEntities(entry.match(/<title>([^<]*)<\/title>/)?.[1] ?? '').trim();
    const published = entry.match(/<published>([^<]+)<\/published>/)?.[1];
    const h = toHighlight(id, title, published ? new Date(published) : null, channel, channelLabel);
    if (h) out.push(h);
  }
  return out;
}

const AGO_MS: Record<string, number> = { second: 1e3, minute: 6e4, hour: 36e5, day: 864e5, week: 7 * 864e5, month: 30 * 864e5, year: 365 * 864e5 };

/** "8 hours ago", "Streamed 2 days ago" → that moment (to the unit); null when not a time. */
export function agoToDate(text: string, now = Date.now()): Date | null {
  const m = text.match(/(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/i);
  return m ? new Date(now - Number(m[1]) * AGO_MS[m[2].toLowerCase()]) : null;
}

/**
 * The highlights in one uploads playlist from YouTube's own browse API — used
 * when the Atom feed fails (YouTube has had it answer 404 for every channel).
 * It gives only a relative upload time ("2 days ago"), close enough for a week.
 */
export function parseBrowse(data: unknown, channelLabel: string, now = Date.now()): Highlight[] {
  type Lockup = { contentId?: string; contentType?: string; metadata?: { lockupMetadataViewModel?: {
    title?: { content?: string };
    metadata?: { contentMetadataViewModel?: { metadataRows?: { metadataParts?: { text?: { content?: string } }[] }[] } };
  } } };
  const lockups: Lockup[] = [];
  const walk = (o: unknown) => {
    if (!o || typeof o !== 'object') return;
    const l = (o as { lockupViewModel?: Lockup }).lockupViewModel;
    if (l) { lockups.push(l); return; }
    for (const v of Object.values(o)) walk(v);
  };
  walk(data);
  const out: Highlight[] = [];
  for (const l of lockups) {
    if (l.contentType && l.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO') continue;
    const meta = l.metadata?.lockupMetadataViewModel;
    const parts = (meta?.metadata?.contentMetadataViewModel?.metadataRows ?? [])
      .flatMap((r) => r.metadataParts ?? []).map((p) => p.text?.content ?? '');
    const at = parts.map((p) => agoToDate(p, now)).find(Boolean) ?? null;
    const channel = channelLabel || parts[0] || '';
    const h = toHighlight(l.contentId, (meta?.title?.content ?? '').trim(), at, channel, channelLabel);
    if (h) out.push(h);
  }
  return out;
}

async function fetchChannel(id: string, label: string): Promise<Highlight[]> {
  // "UULF…" is the channel's long-form uploads: Shorts and live streams left out.
  const playlist = `UULF${id.slice(2)}`;
  try {
    const res = await fetch(`https://www.youtube.com/feeds/videos.xml?playlist_id=${playlist}`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return parseChannelFeed(await res.text(), label);
  } catch (feedErr) {
    try {
      const res = await fetch('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': BROWSER_UA },
        body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: '2.20250101.01.00', hl: 'en', gl: 'US' } }, browseId: `VL${playlist}` }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return parseBrowse(await res.json(), label);
    } catch (err) {
      const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
      console.warn(`[Highlights] ${label || id}: feed ${msg(feedErr)}, browse ${msg(err)}`);
      return [];
    }
  }
}

// ── Where a video can play ────────────────────────────────────────────────

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

/**
 * Whether YouTube's embed page will play the video on another site: true,
 * false when its owner blocks other sites (or it is age-restricted), null when
 * this cannot be told from here (e.g. not available in the server's country).
 */
export function embedVerdict(html: string): boolean | null {
  const page = html.replace(/\\"/g, '"');
  const status = page.match(/"previewPlayabilityStatus":\{"status":"([A-Z_]+)"/)?.[1];
  if (status === 'OK') return !/"previewPlayabilityStatus":\{"status":"OK"[^}]*"playableInEmbed":false/.test(page);
  if (/blocked it from display on this website|playback on other websites has been disabled|confirm your age/i.test(page)) return false;
  return null;
}

/** The countries the owner allows, from YouTube's player data; null when not listed. */
export function allowedCountries(player: unknown): string[] | null {
  const list = (player as { microformat?: { playerMicroformatRenderer?: { availableCountries?: unknown } } })
    ?.microformat?.playerMicroformatRenderer?.availableCountries;
  return Array.isArray(list) && list.length ? list.filter((c): c is string => typeof c === 'string' && /^[A-Z]{2}$/.test(c)) : null;
}

async function checkVideo(id: string): Promise<{ embeddable: boolean | null; countries: string[] | null }> {
  const [embeddable, countries] = await Promise.all([
    fetch(`https://www.youtube.com/embed/${id}?hl=en`, {
      headers: { 'User-Agent': BROWSER_UA, Referer: SITE_REFERER, 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    }).then(async (r) => (r.ok ? embedVerdict(await r.text()) : null)).catch(() => null),
    fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': BROWSER_UA },
      body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: '2.20250101.01.00', hl: 'en' } }, videoId: id }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    }).then(async (r) => (r.ok ? allowedCountries(await r.json()) : null)).catch(() => null),
  ]);
  return { embeddable, countries };
}

// ── The rolling archive ────────────────────────────────────────────────────

let archive = new Map<string, Stored>();
try {
  for (const h of JSON.parse(fs.readFileSync(ARCHIVE, 'utf8'))) archive.set(h.id, h);
} catch {
  // First run: the archive fills from the feeds.
}
let refreshedAt = 0;
let inFlight: Promise<void> | null = null;

// Highlights matched to fixtures, from MySQL (server/matchHighlights.ts sets them).
let matched: Stored[] = [];
export function setMatched(list: Stored[]) { matched = list; }

/** The channel feeds' videos of the week — free candidates for matching fixtures. */
export const archivedVideos = (): Stored[] => [...archive.values()];

function saveArchive() {
  try {
    fs.mkdirSync(path.dirname(ARCHIVE), { recursive: true });
    fs.writeFileSync(ARCHIVE, JSON.stringify([...archive.values()]));
  } catch (err) {
    console.warn('[Highlights] could not save:', err instanceof Error ? err.message : err);
  }
}

/**
 * New videos join the archive once checked, a few at a time; ones whose
 * embed check was inconclusive are checked again.
 */
async function checkAndAdd(fresh: Stored[]) {
  const queue = fresh.filter((h) => !archive.has(h.id) || archive.get(h.id)!.embeddable === null);
  const worker = async () => {
    for (let h = queue.shift(); h; h = queue.shift()) {
      archive.set(h.id, { ...h, ...(await checkVideo(h.id)) });
    }
  };
  await Promise.all(Array.from({ length: CHECK_CONCURRENCY }, worker));
  saveArchive();
}

async function refresh() {
  const channels = channelList();
  const lists = await Promise.all(channels.map(async (c) =>
    (await fetchChannel(c.id, c.label)).map((h): Stored => ({ ...h, channelId: c.id, countries: null }))));
  const now = Date.now();
  const wanted = new Set(channels.map((c) => c.id));
  archive = new Map([...archive].filter(([, h]) => now - Date.parse(h.publishedAt) < WEEK_MS && wanted.has(h.channelId)));
  refreshedAt = now;
  const checking = checkAndAdd(lists.flat().filter((h) => now - Date.parse(h.publishedAt) < WEEK_MS));
  // The very first run waits a little for checked videos; later ones fill in behind.
  if (!archive.size) await Promise.race([checking, new Promise((r) => setTimeout(r, FIRST_RUN_WAIT_MS))]);
  else void checking;
}

/**
 * The week's highlights a viewer in `country` can watch here, newest first,
 * one per match. Videos whose owner forbids playing them on other sites are
 * left out. When several channels show the same match, one known to play
 * embedded wins, then the one earlier in HIGHLIGHT_CHANNELS.
 */
export function weekOf(items: Stored[], channelOrder: string[], country: string | null = null, now = Date.now()): Highlight[] {
  const rank = (h: Stored) => {
    // Matched to its fixture and checked through the Data API: the surest copy.
    if (h.matchId) return -1;
    const i = channelOrder.indexOf(h.channelId);
    return (h.embeddable === null ? channelOrder.length + 1 : 0) + (i < 0 ? channelOrder.length : i);
  };
  const fresh = items.filter((h) => h.embeddable !== false &&
    now - Date.parse(h.publishedAt) < WEEK_MS && playsIn(h, country));
  const kept: { h: Stored; at: number }[] = [];
  for (const h of [...fresh].sort((a, b) => rank(a) - rank(b))) {
    const at = Date.parse(h.publishedAt);
    // The same two clubs within two days is the same match.
    if (kept.some((k) => Math.abs(k.at - at) < SAME_MATCH_MS && sameMatch(k.h.title, h.title))) continue;
    kept.push({ h, at });
  }
  return kept.map((k) => k.h)
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .map(toPublic);
}

const playsIn = (h: Stored, country: string | null) =>
  !country || ((!h.countries || h.countries.includes(country)) && !h.blocked?.includes(country));

const toPublic = ({ channelId: _channel, countries: _countries, blocked: _blocked, ...h }: Stored): Highlight => h;

/** The highlight of one finished fixture, when it has one that plays in `country`. */
export function highlightForMatch(matchId: string, country: string | null = null): Highlight | null {
  const h = matched.find((x) => x.matchId === matchId);
  return h && playsIn(h, country) ? toPublic(h) : null;
}

/**
 * The week's highlights a viewer in `country` (two-letter code; null when
 * unknown) can watch, refreshing first when due. Never throws.
 */
export async function getHighlights(country: string | null = null): Promise<Highlight[]> {
  if (Date.now() - refreshedAt > REFRESH_MS) {
    inFlight ??= refresh().catch((err) => console.warn('[Highlights]', err)).finally(() => { inFlight = null; });
    // With an archive to show, answer now; the refresh lands for the next visitor.
    if (!archive.size) await inFlight;
  }
  // The week's list per viewer country, kept for a minute: pairing every
  // video with its fixture is the costliest part of a request on match day.
  const key = `${refreshedAt}|${country ?? ''}`;
  const hit = weekCache.get(key);
  if (hit && Date.now() - hit.at < WEEK_CACHE_MS) return hit.list;
  // A video both matched and in a channel feed is listed once, as the matched one.
  const ids = new Set(matched.map((h) => h.id));
  const list = weekOf([...matched, ...[...archive.values()].filter((h) => !ids.has(h.id))], channelList().map((c) => c.id), country);
  if (weekCache.size > 300) weekCache.clear();
  weekCache.set(key, { at: Date.now(), list });
  return list;
}

const WEEK_CACHE_MS = 60_000;
const weekCache = new Map<string, { at: number; list: Highlight[] }>();
