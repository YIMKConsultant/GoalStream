import { exec, query } from './db/pool.js';
import * as yt from './youtube.js';
import type { VideoInfo } from './youtube.js';
import {
  archivedVideos, channelList, cleanTitle, clubKey, competitionOf, getHighlights,
  IS_HIGHLIGHT, NOT_A_MATCH, OTHER_SPORT, setMatched, type Stored,
} from './highlights.js';
import { catalogLeagueFor } from './leagueCatalog.js';
import { cleanTeamName, domesticLeagueFor } from './leagueLogos.js';
import { describeLeague } from './rapidApi.js';
import { streamCenter } from './streams/streamCenter.js';

/**
 * Each finished fixture gets its highlight video, found on YouTube with no
 * one searching by hand.
 *
 * Every CYCLE_MS:
 *   1. Fixtures that finished (mc_matches, kept current by the stream
 *      manager from the feed) join match_highlights as 'pending' — once each.
 *   2. Pending fixtures are matched against the channel feeds' videos
 *      (server/highlights.ts) first: those cost no search, only the 1-unit
 *      check.
 *   3. Fixtures still pending whose next check is due are searched with
 *      search.list (100 units): both clubs' names, "highlights", the
 *      competition for major ones, and only videos published after the
 *      final whistle. The results are checked with videos.list (1 unit).
 *      Nothing good enough → searched again later (SCHEDULE_MIN), until the
 *      fixture's window closes ('not_found').
 *   4. Saved videos are checked again (still public, still embeddable, where
 *      they play) — daily in their first week, weekly after. One that stopped
 *      playing is dropped and its fixture searched again.
 *
 * Only football match highlights are ever saved: a video must name both
 * clubs of the fixture, say it is highlights, not be another sport, a video
 * game, a live stream, a preview, a reaction… and must be public, finished
 * processing, allowed to play embedded, not age-restricted, 1–30 minutes,
 * and in a sports / entertainment / news category. It is then scored
 * (scoreVideo) and the best one at or above MIN_SCORE is saved. One video is
 * never saved for two fixtures (UNIQUE video_id).
 *
 * Quota: major competitions (tier 1) may use the day's units up to 90 %,
 * second divisions (tier 2) up to 70 %, the rest — lower divisions, youth,
 * reserves, women's leagues outside the catalog — up to 45 %. The last 10 %
 * stays free for re-checking saved videos.
 *
 * YouTube's terms: nothing is downloaded; only the video id and its
 * metadata are kept, and a video not re-checked in 30 days is not shown.
 * Videos play in YouTube's embedded player on the website and in the app.
 */

export type Tier = 1 | 2 | 3;

const CYCLE_MS = 5 * 60_000;
const FIRST_CYCLE_DELAY_MS = 30_000;
const LOOKBACK_DAYS = 3;
const SEARCHES_PER_CYCLE = 8;
/** Minutes after the final whistle of each search, by tier. */
export const SCHEDULE_MIN: Record<Tier, number[]> = {
  1: [60, 180, 360, 720, 1440, 2880],
  2: [180, 720, 2160],
  3: [480, 1800],
};
/** A pending fixture no search could be afforded for is given up this long after its last scheduled search. */
const GRACE_MIN = 12 * 60;
const CEILING_SHARE: Record<Tier, number> = { 1: 0.9, 2: 0.7, 3: 0.45 };
const REVALIDATE_SHARE = 0.98;
/** Feed fixtures carry the kickoff; the final whistle is about this long after. */
const MATCH_LENGTH_MIN = 115;
/** Highlights are published after the game and within days of it. */
const EARLIEST_AFTER_KICKOFF_MS = 80 * 60_000;
const LATEST_AFTER_KICKOFF_MS = 5 * 24 * 60 * 60_000;
export const MIN_SCORE = 55;
const SHOWN_DAYS = 8;
const MAX_REJECTED = 1200;

// ── Fixtures ───────────────────────────────────────────────────────────────

export interface Fixture {
  id: string;
  home: string;
  away: string;
  league: string;
  kickoffAt: Date | null;
  homeScore?: number | null;
  awayScore?: number | null;
}

const WOMEN = /wom[ae]n|femen|feminin|ladies|\bfrauen\b|\bdames\b|\bn?wsl\b|\buwcl\b|\bliga f\b|d1 arkema/i;
const YOUTH = /\bu-?\d{2}\b|under-?\d{2}|youth|junior|juniores|primavera|academy/i;
const RESERVE_TEAM = /\s(b|ii|2|u-?\d{2})$/i;
const LOWER = /reserve|amateur|regional|tercera|segunda federaci|third|fourth|\bliga 3\b|\bd3\b|division 3|3rd/i;

/** How much a fixture's highlights are worth searching for — 1 first. */
export function tierOf(league: string, home = '', away = ''): Tier {
  const youthOrWomen = WOMEN.test(league) || YOUTH.test(league);
  const reserves = [home, away].some((t) => RESERVE_TEAM.test(t.trim()) || WOMEN.test(t) || YOUTH.test(t));
  if (catalogLeagueFor(league)) return youthOrWomen || reserves ? 2 : 1;
  if (youthOrWomen || reserves || LOWER.test(league)) return 3;
  return domesticLeagueFor(league) ? 2 : 3;
}

/** When the next search is due, or null when none is left. */
export function nextCheck(finishedAt: Date, tier: Tier, searchesDone: number): Date | null {
  const after = SCHEDULE_MIN[tier][searchesDone];
  return after === undefined ? null : new Date(finishedAt.getTime() + after * 60_000);
}

const searchName = (n: string) => cleanTeamName(n)
  .replace(/\([^)]*\)/g, ' ')
  .replace(/\b(FC|CF|AFC|SC|AC|CD|UD|SV|FK|SK|NK|SD)\b\.?/g, ' ')
  .replace(/\s+/g, ' ').trim();

/** "Arsenal vs Chelsea highlights Premier League". */
export function searchQuery(f: Fixture, tier: Tier): string {
  const base = `${searchName(f.home)} vs ${searchName(f.away)} highlights`;
  // The competition helps for the big ones; lower leagues' feed names are not how titles say them.
  return tier === 1 ? `${base} ${f.league}` : base;
}

// ── Is it this fixture's football highlights? ─────────────────────────────

/** A title or name as words: "Brighton & Hove Albion (H)" → "brighton hove albion h". */
const textKey = (s: string) => clubKey(s.replace(/[()]/g, ' '));

// Words too common to stand for a club on their own.
const GENERIC = new Set([
  'united', 'city', 'real', 'club', 'sporting', 'athletic', 'atletico', 'deportivo', 'racing', 'union', 'town',
  'rovers', 'wanderers', 'county', 'albion', 'olympique', 'olympic', 'olympiacos', 'dynamo', 'dinamo', 'red', 'star',
  'stars', 'sport', 'sports', 'football', 'calcio', 'borussia', 'eintracht', 'hapoel', 'maccabi', 'inter', 'saint',
  'san', 'santa', 'nacional', 'national', 'central', 'internacional', 'esporte', 'clube', 'futebol', 'atletic',
  'women', 'ladies', 'reserves', 'youth', 'academy', 'royal', 'young', 'boys', 'new', 'north', 'south', 'east', 'west',
]);

// Names titles use instead of the feed's (keys as textKey makes them).
const ALIASES: Record<string, string[]> = {
  'manchester united': ['man utd', 'man united'],
  'manchester city': ['man city'],
  'tottenham hotspur': ['tottenham', 'spurs'],
  'wolverhampton wanderers': ['wolves'],
  'brighton hove albion': ['brighton'],
  'nottingham forest': ['nottm forest', 'forest'],
  'newcastle united': ['newcastle'],
  'west ham united': ['west ham'],
  'paris saint germain': ['psg', 'paris sg'],
  'inter milan': ['inter'],
  'internazionale': ['inter'],
  'atletico madrid': ['atletico', 'atleti'],
  'atletico de madrid': ['atletico madrid', 'atletico', 'atleti'],
  'barcelona': ['barca'],
  'bayern munich': ['bayern'],
  'bayern munchen': ['bayern', 'bayern munich'],
  'borussia dortmund': ['dortmund', 'bvb'],
  'borussia monchengladbach': ['gladbach', 'monchengladbach'],
  'bayer leverkusen': ['leverkusen'],
  'bayer 04 leverkusen': ['leverkusen'],
  'rb leipzig': ['leipzig'],
  'athletic club': ['athletic bilbao'],
  'athletic bilbao': ['athletic club'],
  'sporting cp': ['sporting lisbon', 'sporting'],
  'internacional': ['inter'],
};

const SUFFIX = /^(b|ii|iii|u\d{2}|women|w|reserves?|femenino|feminino|youth)$/;

/** Where `needle` stands in `words` as whole words, not followed by "B" / "U21" / "Women" unless `own` (the club's own suffix). */
function findWords(words: string[], needle: string, own: boolean): number {
  const n = needle.split(' ');
  for (let i = 0; i + n.length <= words.length; i++) {
    if (!n.every((w, j) => words[i + j] === w)) continue;
    if (!own && SUFFIX.test(words[i + n.length] ?? '')) continue;
    return i;
  }
  return -1;
}

/**
 * How surely `title` names the club: 20 by its name or a common alias, 12 by
 * one distinctive word of it ("Sociedad"), 0 not at all. `at` is where.
 * `side`: the fixture is a women's / youth game, so "Arsenal Women" is
 * Arsenal even when the feed calls the club plain "Arsenal".
 */
export function teamPresence(name: string, title: string, side = false): { score: number; at: number } {
  const key = textKey(cleanTeamName(name));
  if (!key) return { score: 0, at: -1 };
  const words = textKey(title).split(' ');
  const reserve = RESERVE_TEAM.test(` ${key}`);
  for (const k of [key, ...(ALIASES[key] ?? [])]) {
    const at = findWords(words, textKey(k), reserve || side);
    if (at >= 0) return { score: 20, at };
  }
  // A reserve side is only ever named in full — "Poltava" alone is the first team.
  if (reserve) return { score: 0, at: -1 };
  const own = new Set(key.split(' '));
  for (const w of [...own].filter((t) => t.length >= 4 && !GENERIC.has(t) && !/^\d+$/.test(t))) {
    const at = findWords(words, w, side);
    // "Real Madrid" is not Atlético Madrid; "Manchester City" not United.
    const other = (x: string | undefined) => !!x && GENERIC.has(x) && !own.has(x);
    if (at >= 0 && !other(words[at - 1]) && !other(words[at + 1])) return { score: 12, at };
  }
  return { score: 0, at: -1 };
}

const MORE_HIGHLIGHT_WORDS = /\ball goals\b|resumo|[öo]zet|skr[óo]t|h[öo]jdpunkter|cuplikan|t[óo]m t[ắa]t/i;
const VIDEO_GAME = /\b(fifa ?\d{2}|ea ?(sports )?fc ?\d{2}|fc ?2[4-9]|efootball|pes ?20\d\d|pro evolution|football manager|fm ?2\d|simulation|simulated|gameplay|ps[45]|xbox|career mode|ultimate team|vs ai)\b|predict/i;
const NOT_HIGHLIGHTS = /\blive\s*(stream|now|score|commentary|reaction|watch|match|football)\b|livestream|\bstreaming\b|🔴|watch ?along|full (match|game)(?! highlights)|\breplay\b|pre-?match|post-?match|fan ?cam|\bvlog\b|\btiktok\b/i;

/** Whether a title is football match highlights (and not another sport, a game, a stream…). */
export function isFootballHighlight(title: string): boolean {
  return (IS_HIGHLIGHT.test(title) || MORE_HIGHLIGHT_WORDS.test(title)) &&
    !NOT_A_MATCH.test(title) && !OTHER_SPORT.test(title) && !VIDEO_GAME.test(title) && !NOT_HIGHLIGHTS.test(title);
}

// Sports, People & Blogs, Entertainment, News & Politics. Gaming (20) is where FIFA videos live.
const CATEGORIES = new Set(['17', '22', '24', '25']);

/** Whether a video can be shown at all: public, processed, plays embedded, 1–30 minutes. */
export function playable(v: VideoInfo): boolean {
  return v.privacyStatus === 'public' && v.uploadStatus === 'processed' && v.embeddable && !v.ageRestricted &&
    v.liveBroadcastContent === 'none' && v.durationSec >= 60 && v.durationSec <= 1800 && CATEGORIES.has(v.categoryId);
}

const OFFICIAL_CHANNEL = /official|\btv\b|sports?|football|soccer|f[uú]tbol|league|liga|espn|dazn|bein|sky|cbs|nbc|tnt|fox|optus|viaplay|canal|movistar|fubo|paramount|peacock/i;

/**
 * How well a video fits the fixture; null when it is not this fixture's
 * football highlights, or cannot be shown. `trusted`: HIGHLIGHT_CHANNELS.
 */
export function scoreVideo(f: Fixture, v: VideoInfo, trusted: Set<string>): number | null {
  if (!playable(v) || !isFootballHighlight(v.title)) return null;
  const published = Date.parse(v.publishedAt);
  if (!Number.isFinite(published)) return null;
  const kickoff = f.kickoffAt?.getTime() ?? null;
  if (kickoff !== null && (published < kickoff + EARLIEST_AFTER_KICKOFF_MS || published > kickoff + LATEST_AFTER_KICKOFF_MS)) return null;
  // A women's / youth game and the men's / senior one are different matches.
  const fx = `${f.league} ${f.home} ${f.away}`;
  const women = WOMEN.test(fx);
  const youth = YOUTH.test(fx);
  if (women !== WOMEN.test(v.title) || youth !== YOUTH.test(v.title)) return null;

  const home = teamPresence(f.home, v.title, women || youth);
  const away = teamPresence(f.away, v.title, women || youth);
  if (!home.score || !away.score) return null;
  let score = home.score + away.score;
  if (home.at < away.at) score += 5;

  // "2-1" in the title: the right score is near proof; only other scores, another game
  // (an earlier meeting, the other leg).
  if (f.homeScore != null && f.awayScore != null) {
    const lines = [...v.title.matchAll(/(?<![\d/.])(\d{1,2})\s*[-–]\s*(\d{1,2})(?![\d/.])/g)].map((m) => [Number(m[1]), Number(m[2])]);
    if (lines.length) {
      const right = lines.some(([x, y]) => (x === f.homeScore && y === f.awayScore) || (x === f.awayScore && y === f.homeScore));
      if (!right) return null;
      score += 20;
    }
  }

  const titleKey = ` ${textKey(v.title)} `;
  const leagueKey = textKey(f.league);
  const shownLeague = catalogLeagueFor(f.league)?.name;
  if ((leagueKey && titleKey.includes(` ${leagueKey} `)) || (shownLeague && competitionOf(v.title, '').name === shownLeague)) score += 10;

  if (trusted.has(v.channelId)) score += 25;
  else if (teamPresence(f.home, v.channelTitle).score === 20 || teamPresence(f.away, v.channelTitle).score === 20) score += 15;
  else if (OFFICIAL_CHANNEL.test(v.channelTitle)) score += 8;

  const hours = kickoff === null ? 0 : (published - kickoff) / 36e5;
  score += hours <= 24 ? 10 : hours <= 48 ? 5 : 0;
  if (v.durationSec >= 120 && v.durationSec <= 1200) score += 5;
  score += Math.min(10, Math.round(Math.log10(v.views + 1) * 2));
  return score;
}

/** The best-fitting videos first, each with its score; only those at or above MIN_SCORE. */
export function rankVideos(f: Fixture, videos: VideoInfo[], trusted: Set<string>): { v: VideoInfo; score: number }[] {
  return videos
    .map((v) => ({ v, score: scoreVideo(f, v, trusted) }))
    .filter((c): c is { v: VideoInfo; score: number } => c.score !== null && c.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score || b.v.views - a.v.views);
}

// ── MySQL ──────────────────────────────────────────────────────────────────

interface PendingRow {
  match_id: string;
  tier: Tier;
  finished_at: Date;
  searches: number;
  rejected_videos: string | null;
  home_team: string;
  away_team: string;
  league: string;
  kickoff_at: Date | null;
}

const ceilingFor = (tier: Tier) => Math.floor(yt.dailyUnits() * CEILING_SHARE[tier]);
const trustedChannels = () => new Set(channelList().map((c) => c.id));
const rejectedOf = (r: { rejected_videos?: string | null } | Record<string, any>) => new Set((r.rejected_videos ?? '').split(',').filter(Boolean));

function fixtureOf(r: PendingRow): Fixture {
  // The score, while the feed still carries the match.
  const live = streamCenter.fixture(r.match_id);
  return {
    id: r.match_id, home: r.home_team, away: r.away_team, league: r.league,
    kickoffAt: r.kickoff_at ? new Date(r.kickoff_at) : null,
    homeScore: live?.status === 'FINISHED' ? live.homeScore : null,
    awayScore: live?.status === 'FINISHED' ? live.awayScore : null,
  };
}

const PENDING_SQL = `
  SELECT h.match_id, h.tier, h.finished_at, h.searches, h.rejected_videos, m.home_team, m.away_team, m.league, m.kickoff_at
  FROM match_highlights h JOIN mc_matches m ON m.id = h.match_id
  WHERE h.status = 'pending'`;

/** Step 1: finished fixtures join the queue, once each. */
async function enqueueFinished() {
  const rows = await query(`
    SELECT m.id, m.home_team, m.away_team, m.league, m.kickoff_at
    FROM mc_matches m LEFT JOIN match_highlights h ON h.match_id = m.id
    WHERE h.match_id IS NULL AND m.kickoff_at > UTC_TIMESTAMP() - INTERVAL ? DAY
      AND (m.status = 'FINISHED'
        -- the feed lost a game mid-way: it is long over
        OR (m.status IN ('LIVE', 'HT') AND m.kickoff_at < UTC_TIMESTAMP() - INTERVAL 3 HOUR))
    LIMIT 500`, [LOOKBACK_DAYS]);
  if (!rows.length) return;
  const now = Date.now();
  const values = rows.map((r) => {
    const tier = tierOf(r.league, r.home_team, r.away_team);
    const finished = new Date(Math.min(now, new Date(r.kickoff_at).getTime() + MATCH_LENGTH_MIN * 60_000));
    return [r.id, tier, finished, nextCheck(finished, tier, 0)];
  });
  await exec('INSERT IGNORE INTO match_highlights (match_id, tier, finished_at, next_check_at) VALUES ?', [values]);
}

/** Video ids already saved for some fixture. */
async function usedIds(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await query('SELECT video_id FROM match_highlights WHERE video_id IN (?)', [ids]);
  return new Set(rows.map((r) => r.video_id));
}

const list = (c: string[] | null) => (c?.length ? c.join(',').slice(0, 1000) : null);

/** Save the first candidate no other fixture has; false when none could be saved. */
async function saveBest(f: Fixture, ranked: { v: VideoInfo; score: number }[]): Promise<boolean> {
  for (const { v, score } of ranked) {
    try {
      const res = await exec(
        `UPDATE match_highlights SET status = 'found', video_id = ?, title = ?, channel_id = ?, channel_title = ?,
           published_at = ?, duration_sec = ?, thumbnail_url = ?, allowed_countries = ?, blocked_countries = ?,
           score = ?, validated_at = UTC_TIMESTAMP(), last_checked_at = UTC_TIMESTAMP(), next_check_at = NULL
         WHERE match_id = ? AND status = 'pending'`,
        [v.id, v.title.slice(0, 255), v.channelId.slice(0, 32), v.channelTitle.slice(0, 120), new Date(v.publishedAt),
          v.durationSec, v.thumbnail.slice(0, 255), list(v.allowedCountries), list(v.blockedCountries), score, f.id],
      );
      if (res.affectedRows) console.log(`[Highlights] ${f.home} vs ${f.away}: "${v.title}" (${v.channelTitle}, score ${score})`);
      return true;
    } catch (err: any) {
      if (err?.code !== 'ER_DUP_ENTRY') throw err;   // saved for another fixture meanwhile: next one
    }
  }
  return false;
}

// Archive videos already checked against a fixture (no need to spend the unit again).
const triedArchive = new Set<string>();

/** Step 2: the channel feeds' videos, matched for free (1 unit per 50 to check them). */
async function matchFromArchive() {
  const pending = (await query<PendingRow>(PENDING_SQL)).map((r) => ({ r, f: fixtureOf(r), rejected: rejectedOf(r) }));
  if (!pending.length) return;
  const archive = archivedVideos();
  const want = new Map<string, string[]>();   // match id → candidate video ids
  for (const { f, rejected } of pending) {
    const kickoff = f.kickoffAt?.getTime() ?? 0;
    const ids = archive.filter((h) => {
      const at = Date.parse(h.publishedAt);
      return !rejected.has(h.id) && !triedArchive.has(`${f.id}|${h.id}`) &&
        at >= kickoff + EARLIEST_AFTER_KICKOFF_MS && at <= kickoff + LATEST_AFTER_KICKOFF_MS &&
        isFootballHighlight(h.title) && teamPresence(f.home, h.title).score > 0 && teamPresence(f.away, h.title).score > 0;
    }).map((h) => h.id);
    if (ids.length) want.set(f.id, ids);
  }
  if (!want.size) return;
  const all = [...new Set([...want.values()].flat())];
  const used = await usedIds(all);
  const fresh = all.filter((id) => !used.has(id));
  const info = fresh.length ? await yt.getVideos(fresh, ceilingFor(1)) : new Map<string, VideoInfo>();
  if (!info) return;   // quota: try again next cycle
  const trusted = trustedChannels();
  for (const { f } of pending) {
    const ids = want.get(f.id);
    if (!ids) continue;
    for (const id of ids) triedArchive.add(`${f.id}|${id}`);
    const ranked = rankVideos(f, ids.map((id) => info.get(id)).filter((v): v is VideoInfo => !!v), trusted);
    if (ranked.length) await saveBest(f, ranked);
  }
  if (triedArchive.size > 20_000) triedArchive.clear();
}

/** Step 3: due fixtures searched on YouTube, most important first. */
async function searchDue() {
  const rows = await query<PendingRow>(`${PENDING_SQL} AND h.next_check_at <= UTC_TIMESTAMP() ORDER BY h.tier, h.finished_at LIMIT 100`);
  const trusted = trustedChannels();
  let searched = 0;
  for (const r of rows) {
    if (searched >= SEARCHES_PER_CYCLE) break;
    const tier = Number(r.tier) as Tier;
    const ceiling = ceilingFor(tier);
    // Room for the search and the check that follows; if not, this tier waits for tomorrow's units.
    if (!(await yt.canSpend(yt.SEARCH_COST + yt.VIDEOS_COST, ceiling))) continue;
    const f = fixtureOf(r);
    const kickoff = f.kickoffAt?.getTime() ?? new Date(r.finished_at).getTime() - MATCH_LENGTH_MIN * 60_000;
    let ids: string[] | null;
    try {
      ids = await yt.searchVideos({
        q: searchQuery(f, tier),
        publishedAfter: new Date(kickoff + EARLIEST_AFTER_KICKOFF_MS),
        publishedBefore: new Date(kickoff + LATEST_AFTER_KICKOFF_MS),
      }, ceiling);
    } catch (err) {
      console.warn('[Highlights] YouTube search failed:', (err as Error).message);
      return;   // quota or key trouble: nothing more this cycle
    }
    if (ids === null) continue;
    searched++;
    const rejected = rejectedOf(r);
    const used = await usedIds(ids);
    const fresh = ids.filter((id) => !rejected.has(id) && !used.has(id));
    // The search is paid for: its check may use the whole day's units.
    const info = fresh.length ? await yt.getVideos(fresh, yt.dailyUnits()).catch(() => null) : new Map<string, VideoInfo>();
    const ranked = info ? rankVideos(f, [...info.values()], trusted) : [];
    if (ranked.length && await saveBest(f, ranked)) continue;
    const done = Number(r.searches) + 1;
    const next = nextCheck(new Date(r.finished_at), tier, done);
    await exec(
      `UPDATE match_highlights SET searches = ?, last_checked_at = UTC_TIMESTAMP(), next_check_at = ?,
         status = IF(? IS NULL, 'not_found', status) WHERE match_id = ? AND status = 'pending'`,
      [done, next, next, r.match_id],
    );
  }
}

/** Step 4: saved videos checked again; ones that stopped playing are dropped. */
async function revalidate() {
  const rows = await query(`
    SELECT h.match_id, h.video_id, h.tier, h.finished_at, h.searches, h.rejected_videos
    FROM match_highlights h
    WHERE h.status = 'found' AND (h.validated_at IS NULL OR h.validated_at < UTC_TIMESTAMP() -
      INTERVAL IF(h.published_at > UTC_TIMESTAMP() - INTERVAL 7 DAY, 1, 7) DAY)
    ORDER BY h.validated_at LIMIT 500`);
  if (!rows.length) return;
  const info = await yt.getVideos(rows.map((r) => r.video_id), Math.floor(yt.dailyUnits() * REVALIDATE_SHARE));
  if (!info) return;
  for (const r of rows) {
    const v = info.get(r.video_id);
    if (v && playable(v)) {
      await exec(
        `UPDATE match_highlights SET validated_at = UTC_TIMESTAMP(), title = ?, channel_title = ?, thumbnail_url = ?,
           allowed_countries = ?, blocked_countries = ? WHERE match_id = ?`,
        [v.title.slice(0, 255), v.channelTitle.slice(0, 120), v.thumbnail.slice(0, 255), list(v.allowedCountries), list(v.blockedCountries), r.match_id],
      );
      continue;
    }
    // Deleted, made private, or no longer allowed to play embedded: look for another.
    let rejected = [...rejectedOf(r), r.video_id].join(',');
    if (rejected.length > MAX_REJECTED) rejected = rejected.slice(-MAX_REJECTED).replace(/^[^,]*,/, '');
    const next = nextCheck(new Date(r.finished_at), Number(r.tier) as Tier, Number(r.searches));
    await exec(
      `UPDATE match_highlights SET status = IF(? IS NULL, 'not_found', 'pending'), video_id = NULL, title = NULL,
         channel_id = NULL, channel_title = NULL, published_at = NULL, duration_sec = NULL, thumbnail_url = NULL,
         allowed_countries = NULL, blocked_countries = NULL, score = NULL, validated_at = NULL,
         next_check_at = ?, rejected_videos = ? WHERE match_id = ?`,
      [next, next, rejected, r.match_id],
    );
    console.log(`[Highlights] ${r.video_id} no longer plays embedded — dropped`);
  }
}

/** Pending fixtures past their last scheduled search (never afforded) are given up. */
async function expire() {
  const last = (t: Tier) => SCHEDULE_MIN[t][SCHEDULE_MIN[t].length - 1] + GRACE_MIN;
  await exec(
    `UPDATE match_highlights SET status = 'not_found', next_check_at = NULL
     WHERE status = 'pending' AND finished_at < UTC_TIMESTAMP() - INTERVAL (CASE tier WHEN 1 THEN ? WHEN 2 THEN ? ELSE ? END) MINUTE`,
    [last(1), last(2), last(3)],
  );
}

const splitList = (s: string | null) => (s ? s.split(',').filter(Boolean) : null);

/** The saved highlights of the last days, for the Highlights page and match pages. */
async function loadMatched() {
  const rows = await query(`
    SELECT h.*, m.league FROM match_highlights h JOIN mc_matches m ON m.id = h.match_id
    WHERE h.status = 'found' AND h.published_at > UTC_TIMESTAMP() - INTERVAL ? DAY
      AND h.validated_at > UTC_TIMESTAMP() - INTERVAL 30 DAY`, [SHOWN_DAYS]);
  setMatched(rows.map((r): Stored => {
    const league = describeLeague(r.league);
    return {
      id: r.video_id,
      title: cleanTitle(r.title, r.channel_title),
      competition: league.name,
      logo: league.logo,
      channel: r.channel_title || 'YouTube',
      publishedAt: new Date(r.published_at).toISOString(),
      thumbnail: r.thumbnail_url || `https://i.ytimg.com/vi/${r.video_id}/maxresdefault.jpg`,
      thumbnailFallback: `https://i.ytimg.com/vi/${r.video_id}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${r.video_id}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${r.video_id}`,
      embeddable: true,
      matchId: r.match_id,
      channelId: r.channel_id ?? '',
      countries: splitList(r.allowed_countries),
      blocked: splitList(r.blocked_countries),
    };
  }));
}

// ── The job ────────────────────────────────────────────────────────────────

let running: Promise<void> | null = null;
let lastError = '';

export function cycle(): Promise<void> {
  running ??= (async () => {
    try {
      if (yt.apiKey()) {
        await enqueueFinished();
        // Refreshes the channel feeds when due (free) — the archive step reads them.
        await getHighlights().catch(() => {});
        await matchFromArchive();
        await searchDue();
        await revalidate();
        await expire();
      }
      await loadMatched();
      lastError = '';
    } catch (err) {
      const msg = (err as Error).message;
      if (msg !== lastError) console.warn('[Highlights] Fixture highlights cycle failed:', msg);
      lastError = msg;
    } finally {
      running = null;
    }
  })();
  return running;
}

let started = false;

export function start() {
  if (started) return;
  started = true;
  if (!yt.apiKey()) console.log('[Highlights] YOUTUBE_API_KEY is not set — finished matches get no highlight of their own (channel feeds only).');
  setTimeout(() => void cycle(), FIRST_CYCLE_DELAY_MS);
  setInterval(() => void cycle(), CYCLE_MS);
}
