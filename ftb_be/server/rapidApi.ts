import fs from 'fs';
import path from 'path';
import { ApiStatus, League, Match, MatchStatus, StreamLink, Team } from './types.js';
import * as settings from './settingsStore.js';
import { normalizeMatchId, opaqueMatchId } from './matchId.js';
import { catalogLeagueFor, LEAGUE_CATALOG, type CatalogLeague } from './leagueCatalog.js';
import { QuotaBudget } from './quotaBudget.js';
import * as apiCalls from './db/apiCalls.js';
import { CATALOG_LOGOS, cleanTeamName, domesticLeagueFor, isPlaceholderLogo, vietnameseLeagueName } from './leagueLogos.js';
import { fixTeamLogos, usableLeagueLogo } from './teamLogos.js';
import { weekAhead, type EspnFixture } from './espnFixtures.js';

// Shape returned by GET /matches on football-live-streaming-api.p.rapidapi.com.
// Older deployments used /all-match with different field names, so the mapper
// still accepts those aliases where they overlap.
export interface RapidApiMatchItem {
  id?: string | number;
  match_time?: string | number;
  match_status?: string;
  home_team_name?: string;
  home_team_logo?: string;
  homeTeamScore?: string | number;
  away_team_name?: string;
  away_team_logo?: string;
  awayTeamScore?: string | number;
  league_name?: string;
  league_logo?: string;
  servers?: RapidApiStreamServer[];
  league?: string;
  home_name?: string;
  home_flag?: string;
  away_name?: string;
  away_flag?: string;
  date?: string; // YYYY-MM-DD
  time?: string; // "HH:mm" in the docs, "HH:mm:ss" in the live feed
  kickoff?: string; // ISO 8601 with offset - authoritative when present
  status?: 'LIVE' | 'Live' | 'Upcoming' | 'Finished' | string;
  score?: string; // "1 - 0"
  currentMinutes?: number | string | null;
}

interface RapidApiStreamServer {
  name?: string;
  url?: string;
  header?: Record<string, string>;
  type?: 'direct' | 'drm' | 'referer' | string;
}

interface RapidApiMatchesResponse {
  matches?: unknown;
  result?: unknown;
  data?: unknown;
  pagination?: {
    page?: number;
    totalPages?: number;
    hasNext?: boolean;
  };
}

const RAPID_PREFIX = 'rapid-';
const FIXTURES_ENDPOINT = '/matches';
// The last good fixtures feed survives a restart here, so a restart shows
// fixtures immediately instead of an empty page while the first fetch runs.
// Bump the version whenever the mapping changes (ids, league catalog…), so a
// cache mapped by older code is not served after an update.
const DISK_CACHE = path.join(process.cwd(), '.cache', 'rapidapi-matches-v7.json');
const UPSTREAM_TIMEOUT_MS = 15_000;
// How often the full fixtures list is fetched (whether or not anyone is on the
// site), how many pages of 20 that takes, and how often live scores are fetched
// while someone is watching. Read per use so a change on /admin/settings
// applies without a restart (see settingsStore.ts).
const feedRefreshMs = () => Math.max(Number(settings.get('FEED_REFRESH_SECONDS')) || 900, 60) * 1000;
const maxPages = () => Math.max(Number(settings.get('RAPIDAPI_MAX_PAGES')) || 3, 1);
const liveRefreshMs = () => Math.max(Number(settings.get('LIVE_REFRESH_SECONDS')) || 60, 15) * 1000;
const LIVE_MAX_PAGES = 5;
// A full list older than this is refreshed before live scores.
const BASE_URGENT_MS = 6 * 60 * 60 * 1000;
// How often the scheduler checks what is due. Nothing else calls RapidAPI.
const SCHEDULE_TICK_MS = 5_000;
// Live scores are also fetched around kickoff for games the feed has not yet
// marked live: from this long before kickoff to this long after.
const KICKOFF_BEFORE_MS = 15 * 60_000;
const KICKOFF_AFTER_MS = 30 * 60_000;
// After a failed refresh, the next try waits 1, 2, 5, then 10 minutes, so an
// outage does not spend a request every few seconds.
const RETRY_STEPS_MS = [60_000, 120_000, 300_000, 600_000];
// With less than this share of the plan left, every interval is stretched.
const QUOTA_LOW_SHARE = 0.05;
const QUOTA_LOW_STRETCH = 4;
// RAPIDAPI_FETCH=false (e.g. on a developer's PC) serves the last saved
// fixtures and never calls RapidAPI, so development does not spend the plan.
const fetchEnabled = () => !/^(0|false|no|off)$/i.test((process.env.RAPIDAPI_FETCH ?? '').trim());
// Shown in place of a flag the feed did not send; TeamCrest falls back to initials on ''.
const NO_LOGO = '';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toShortName(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  const initials = words.length >= 3 ? words.map(w => w[0]).join('') : name.replace(/\s+/g, '');
  return initials.substring(0, 3).toUpperCase();
}

function parseScore(score: string | undefined): [number, number] {
  const m = /(\d+)\s*-\s*(\d+)/.exec(score || '');
  return m ? [Number(m[1]), Number(m[2])] : [0, 0];
}

function toScore(value: string | number | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

// The feed only carries a competition name. This table gives the common ones a
// country, flag and short code so the UI can show more than a slug; anything
// not listed falls back to a generated code and "International".
const KNOWN_LEAGUES: { match: RegExp; code: string; country: string; flag: string; cc?: string }[] = [
  // Countries the rest of this table would miss or misfile ("Mauritania Ligue 1" is not French).
  { match: /mauritan/i, code: 'MTN', country: 'Mauritania', flag: '🇲🇷', cc: 'mr' },
  { match: /\bspain\b|spanish/i, code: 'ESP', country: 'Spain', flag: '🇪🇸', cc: 'es' },
  { match: /\bmex\b/i, code: 'MEX', country: 'Mexico', flag: '🇲🇽', cc: 'mx' },
  { match: /\bchi\b/i, code: 'CHI', country: 'Chile', flag: '🇨🇱', cc: 'cl' },
  { match: /\bbra\b|goiano|carioca|paulista|gaucho|potiguar|mineiro|taca fpf/i, code: 'BRA', country: 'Brazil', flag: '🇧🇷', cc: 'br' },
  { match: /\bpar\b|paraguay/i, code: 'PAR', country: 'Paraguay', flag: '🇵🇾', cc: 'py' },
  { match: /urugua/i, code: 'URU', country: 'Uruguay', flag: '🇺🇾', cc: 'uy' },
  { match: /\bperu/i, code: 'PER', country: 'Peru', flag: '🇵🇪', cc: 'pe' },
  { match: /ecuador/i, code: 'ECU', country: 'Ecuador', flag: '🇪🇨', cc: 'ec' },
  { match: /israel/i, code: 'ISR', country: 'Israel', flag: '🇮🇱', cc: 'il' },
  { match: /belarus/i, code: 'BLR', country: 'Belarus', flag: '🇧🇾', cc: 'by' },
  { match: /latvia/i, code: 'LVA', country: 'Latvia', flag: '🇱🇻', cc: 'lv' },
  { match: /lithuania/i, code: 'LTU', country: 'Lithuania', flag: '🇱🇹', cc: 'lt' },
  { match: /eston/i, code: 'EST', country: 'Estonia', flag: '🇪🇪', cc: 'ee' },
  { match: /georgia/i, code: 'GEO', country: 'Georgia', flag: '🇬🇪', cc: 'ge' },
  { match: /sloven/i, code: 'SVN', country: 'Slovenia', flag: '🇸🇮', cc: 'si' },
  { match: /slovak/i, code: 'SVK', country: 'Slovakia', flag: '🇸🇰', cc: 'sk' },
  { match: /bulgar/i, code: 'BUL', country: 'Bulgaria', flag: '🇧🇬', cc: 'bg' },
  { match: /cyprus|cypriot/i, code: 'CYP', country: 'Cyprus', flag: '🇨🇾', cc: 'cy' },
  { match: /iceland/i, code: 'ISL', country: 'Iceland', flag: '🇮🇸', cc: 'is' },
  { match: /finland|finnish|veikkaus/i, code: 'FIN', country: 'Finland', flag: '🇫🇮', cc: 'fi' },
  { match: /ireland|irish/i, code: 'IRL', country: 'Ireland', flag: '🇮🇪', cc: 'ie' },
  { match: /gibraltar/i, code: 'GIB', country: 'Gibraltar', flag: '🇬🇮', cc: 'gi' },
  { match: /andorr/i, code: 'AND', country: 'Andorra', flag: '🇦🇩', cc: 'ad' },
  { match: /bermuda/i, code: 'BER', country: 'Bermuda', flag: '🇧🇲', cc: 'bm' },
  { match: /dominican/i, code: 'DOM', country: 'Dominican Republic', flag: '🇩🇴', cc: 'do' },
  { match: /guatemal/i, code: 'GUA', country: 'Guatemala', flag: '🇬🇹', cc: 'gt' },
  { match: /salvador/i, code: 'SLV', country: 'El Salvador', flag: '🇸🇻', cc: 'sv' },
  { match: /hondur/i, code: 'HON', country: 'Honduras', flag: '🇭🇳', cc: 'hn' },
  { match: /costa rica/i, code: 'CRC', country: 'Costa Rica', flag: '🇨🇷', cc: 'cr' },
  { match: /jamaica/i, code: 'JAM', country: 'Jamaica', flag: '🇯🇲', cc: 'jm' },
  { match: /kuwait/i, code: 'KUW', country: 'Kuwait', flag: '🇰🇼', cc: 'kw' },
  { match: /uganda/i, code: 'UGA', country: 'Uganda', flag: '🇺🇬', cc: 'ug' },
  { match: /nigeria/i, code: 'NGA', country: 'Nigeria', flag: '🇳🇬', cc: 'ng' },
  { match: /ghana/i, code: 'GHA', country: 'Ghana', flag: '🇬🇭', cc: 'gh' },
  { match: /kenya/i, code: 'KEN', country: 'Kenya', flag: '🇰🇪', cc: 'ke' },
  { match: /tunisia/i, code: 'TUN', country: 'Tunisia', flag: '🇹🇳', cc: 'tn' },
  { match: /\bvietnam|v\.?league/i, code: 'VIE', country: 'Vietnam', flag: '🇻🇳', cc: 'vn' },
  { match: /\bital/i, code: 'ITA', country: 'Italy', flag: '🇮🇹', cc: 'it' },
  { match: /german/i, code: 'GER', country: 'Germany', flag: '🇩🇪', cc: 'de' },
  { match: /\bfrench\b|\bfrance\b/i, code: 'FRA', country: 'France', flag: '🇫🇷', cc: 'fr' },
  { match: /uefa champions league/i, code: 'UCL', country: 'Europe', flag: '🇪🇺', cc: 'eu' },
  { match: /uefa europa league/i, code: 'UEL', country: 'Europe', flag: '🇪🇺', cc: 'eu' },
  { match: /uefa (europa )?conference league/i, code: 'UECL', country: 'Europe', flag: '🇪🇺', cc: 'eu' },
  { match: /^(english )?premier league$/i, code: 'EPL', country: 'England', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', cc: 'gb-eng' },
  { match: /english football league championship/i, code: 'ELC', country: 'England', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', cc: 'gb-eng' },
  { match: /english football league cup|carabao/i, code: 'EFL', country: 'England', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', cc: 'gb-eng' },
  { match: /^(english |emirates |the )?fa cup$/i, code: 'FAC', country: 'England', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', cc: 'gb-eng' },
  { match: /spanish la liga|^la liga/i, code: 'LAL', country: 'Spain', flag: '🇪🇸', cc: 'es' },
  { match: /italian serie a|^serie a$/i, code: 'SA', country: 'Italy', flag: '🇮🇹', cc: 'it' },
  { match: /italian serie [bc]/i, code: 'SB', country: 'Italy', flag: '🇮🇹', cc: 'it' },
  { match: /^(german )?(2\. ?)?bundesliga$/i, code: 'BUN', country: 'Germany', flag: '🇩🇪', cc: 'de' },
  { match: /german 3\.?liga/i, code: '3L', country: 'Germany', flag: '🇩🇪', cc: 'de' },
  { match: /ligue 1/i, code: 'L1', country: 'France', flag: '🇫🇷', cc: 'fr' },
  { match: /ligue 2/i, code: 'L2', country: 'France', flag: '🇫🇷', cc: 'fr' },
  { match: /eredivisie/i, code: 'ERE', country: 'Netherlands', flag: '🇳🇱', cc: 'nl' },
  { match: /primeira liga|portug/i, code: 'PPL', country: 'Portugal', flag: '🇵🇹', cc: 'pt' },
  { match: /scottish/i, code: 'SPL', country: 'Scotland', flag: '🏴󠁧󠁢󠁳󠁣󠁴󠁿', cc: 'gb-sct' },
  { match: /brazil/i, code: 'BRA', country: 'Brazil', flag: '🇧🇷', cc: 'br' },
  { match: /argentin/i, code: 'ARG', country: 'Argentina', flag: '🇦🇷', cc: 'ar' },
  { match: /copa libertadores|copa sudamericana|conmebol/i, code: 'CONMEBOL', country: 'South America', flag: '🌎' },
  { match: /concacaf/i, code: 'CONCACAF', country: 'North America', flag: '🌎' },
  { match: /\bmls\b|major league soccer|usl|united states/i, code: 'USA', country: 'United States', flag: '🇺🇸', cc: 'us' },
  { match: /afc champions|asian/i, code: 'AFC', country: 'Asia', flag: '🌏' },
  { match: /\bcaf\b|african/i, code: 'CAF', country: 'Africa', flag: '🌍' },
  { match: /world cup|fifa/i, code: 'FIFA', country: 'World', flag: '🌐' },
  { match: /saudi/i, code: 'KSA', country: 'Saudi Arabia', flag: '🇸🇦', cc: 'sa' },
  { match: /turk|süper lig/i, code: 'TUR', country: 'Turkey', flag: '🇹🇷', cc: 'tr' },
  { match: /russia/i, code: 'RUS', country: 'Russia', flag: '🇷🇺', cc: 'ru' },
  { match: /belgi/i, code: 'BEL', country: 'Belgium', flag: '🇧🇪', cc: 'be' },
  { match: /sweden|swedish|allsvenskan/i, code: 'SWE', country: 'Sweden', flag: '🇸🇪', cc: 'se' },
  { match: /norw|eliteserien/i, code: 'NOR', country: 'Norway', flag: '🇳🇴', cc: 'no' },
  { match: /danish|denmark/i, code: 'DEN', country: 'Denmark', flag: '🇩🇰', cc: 'dk' },
  { match: /greek|greece/i, code: 'GRE', country: 'Greece', flag: '🇬🇷', cc: 'gr' },
  { match: /czech/i, code: 'CZE', country: 'Czechia', flag: '🇨🇿', cc: 'cz' },
  { match: /mexic|liga mx/i, code: 'MEX', country: 'Mexico', flag: '🇲🇽', cc: 'mx' },
  { match: /colombia|categor[ií]a primera/i, code: 'COL', country: 'Colombia', flag: '🇨🇴', cc: 'co' },
  { match: /chile/i, code: 'CHI', country: 'Chile', flag: '🇨🇱', cc: 'cl' },
  { match: /venezuel/i, code: 'VEN', country: 'Venezuela', flag: '🇻🇪', cc: 've' },
  { match: /bolivia/i, code: 'BOL', country: 'Bolivia', flag: '🇧🇴', cc: 'bo' },
  { match: /egypt/i, code: 'EGY', country: 'Egypt', flag: '🇪🇬', cc: 'eg' },
  { match: /japan|j\.?league|\bj1\b/i, code: 'JPN', country: 'Japan', flag: '🇯🇵', cc: 'jp' },
  { match: /korea|k league/i, code: 'KOR', country: 'South Korea', flag: '🇰🇷', cc: 'kr' },
  { match: /china|chinese|\bcfa\b/i, code: 'CHN', country: 'China', flag: '🇨🇳', cc: 'cn' },
  { match: /indonesia/i, code: 'IDN', country: 'Indonesia', flag: '🇮🇩', cc: 'id' },
  { match: /malaysia/i, code: 'MYS', country: 'Malaysia', flag: '🇲🇾', cc: 'my' },
  { match: /thai/i, code: 'THA', country: 'Thailand', flag: '🇹🇭', cc: 'th' },
  { match: /austral|a-league/i, code: 'AUS', country: 'Australia', flag: '🇦🇺', cc: 'au' },
  { match: /canad/i, code: 'CAN', country: 'Canada', flag: '🇨🇦', cc: 'ca' },
  { match: /hungar/i, code: 'HUN', country: 'Hungary', flag: '🇭🇺', cc: 'hu' },
  { match: /azerbaijan/i, code: 'AZE', country: 'Azerbaijan', flag: '🇦🇿', cc: 'az' },
  { match: /bhutan/i, code: 'BTN', country: 'Bhutan', flag: '🇧🇹', cc: 'bt' },
  { match: /india/i, code: 'IND', country: 'India', flag: '🇮🇳', cc: 'in' },
  { match: /polish|poland|ekstraklasa/i, code: 'POL', country: 'Poland', flag: '🇵🇱', cc: 'pl' },
  { match: /austria/i, code: 'AUT', country: 'Austria', flag: '🇦🇹', cc: 'at' },
  { match: /swiss|switzerland/i, code: 'SUI', country: 'Switzerland', flag: '🇨🇭', cc: 'ch' },
  { match: /ukrain/i, code: 'UKR', country: 'Ukraine', flag: '🇺🇦', cc: 'ua' },
  { match: /croat/i, code: 'CRO', country: 'Croatia', flag: '🇭🇷', cc: 'hr' },
  { match: /serb/i, code: 'SRB', country: 'Serbia', flag: '🇷🇸', cc: 'rs' },
  { match: /roman/i, code: 'ROU', country: 'Romania', flag: '🇷🇴', cc: 'ro' },
];

// Windows has no emoji flags, so a flag image stands in where a league has no logo.
const flagImage = (cc?: string) => (cc ? `https://flagcdn.com/w160/${cc}.png` : '');
const catalogLogo = (c: CatalogLeague) => CATALOG_LOGOS[c.id] ?? flagImage(c.cc);

/**
 * A competition as GoalStream shows it. `logo` is its own logo when known
 * (leagueLogos.ts); `flagLogo` is the country flag, '' for a region —
 * the clients then draw a globe or trophy.
 */
export function describeLeague(feedName: string) {
  const info = describeLeagueName(feedName);
  leagueInfo.set(info.id, info);
  return info;
}

type LeagueInfo = ReturnType<typeof describeLeagueName>;
// Every league described so far, by id: fixtures carry the shown name, which
// does not always lead back to the same league ("Primera División").
const leagueInfo = new Map<string, LeagueInfo>();
const infoFor = (league: Match['league']) => leagueInfo.get(league.id) ?? describeLeague(league.name);

function describeLeagueName(feedName: string) {
  // Some of the feed is in Vietnamese; it is read as its English equivalent.
  const name = vietnameseLeagueName(feedName);
  // A catalog competition is filed under its one canonical id and name, so
  // "UEFA Nations League A" and "UEFA Nations League B" are one league.
  const cat = catalogLeagueFor(name);
  if (cat) {
    return { id: cat.id, name: cat.name, code: cat.code, country: cat.country, flag: cat.flag, logo: CATALOG_LOGOS[cat.id] ?? '', flagLogo: flagImage(cat.cc) };
  }
  const dom = domesticLeagueFor(name);
  if (dom) {
    const full = dom.name.toLowerCase().includes(dom.country.toLowerCase()) ? dom.name : `${dom.country} ${dom.name}`;
    return { id: slugify(full), name: dom.name, code: dom.code, country: dom.country, flag: dom.flag, logo: dom.logo ?? '', flagLogo: flagImage(dom.cc) };
  }
  const known = KNOWN_LEAGUES.find(k => k.match.test(name));
  return {
    id: slugify(name),
    name,
    code: known?.code ?? toShortName(name),
    country: known?.country ?? 'International',
    flag: known?.flag ?? '🌐',
    logo: '',
    flagLogo: flagImage(known?.cc),
  };
}

/**
 * The league logo to show: its own when known, else the feed's (unless it is
 * the placeholder or does not load), else the country flag.
 */
function leagueLogo(m: Match): string {
  const info = infoFor(m.league);
  return info.logo || usableLeagueLogo(isPlaceholderLogo(m.league.logo) ? '' : m.league.logo, info.flagLogo);
}

// The feed spells status as "LIVE" in the docs and "Live" in practice, so
// matching is on lower-cased words. Whole words, not substrings: "ft" inside
// "after" or "pen" inside "pending" must not count.
function mapStatus(status: string | undefined, currentMinutes?: number | string | null): MatchStatus {
  const words = new Set((status || '').toLowerCase().split(/[^a-z0-9+]+/).filter(Boolean));
  const minuteText = typeof currentMinutes === 'string' ? currentMinutes.trim().toLowerCase() : '';
  if (words.has('ht') || words.has('halftime') || words.has('half-time') || minuteText === 'ht') return 'HT';
  if (words.has('live') || words.has('inplay') || words.has('playing')) return 'LIVE';
  if (words.has('vs') || words.has('upcoming') || words.has('scheduled')) return 'UPCOMING';
  if (['finished', 'finish', 'ended', 'ft', 'aet', 'pen', 'pens', 'full-time', 'fulltime'].some(w => words.has(w))) return 'FINISHED';
  return 'UPCOMING';
}

// Estimated match clock from time since kickoff, for feeds that don't send a
// minute. The first half holds at 45 for ~3 min of stoppage, then ~15 min of
// half-time is shown as HT and the second half restarts at 46 (elapsed 64).
// Past ~130 min the minute is unknown (extra time or a late kickoff), and a
// "live" game 4 h after kickoff is the feed not having caught up — it is
// shown as finished rather than stuck at 90'.
function estimateClock(elapsedMs: number): { minute?: number; halfTime: boolean; stale: boolean } {
  if (!Number.isFinite(elapsedMs)) return { halfTime: false, stale: false };
  const m = Math.floor(elapsedMs / 60000);
  if (m >= 240) return { halfTime: false, stale: true };
  if (m > 130) return { halfTime: false, stale: false };
  if (m < 1) return { minute: 1, halfTime: false, stale: false };
  if (m <= 45) return { minute: m, halfTime: false, stale: false };
  if (m <= 48) return { minute: 45, halfTime: false, stale: false };    // first-half stoppage
  if (m <= 63) return { halfTime: true, stale: false };                 // half-time
  if (m <= 108) return { minute: m - 18, halfTime: false, stale: false }; // second half
  return { minute: 90, halfTime: false, stale: false };                 // stoppage time
}

/**
 * The live clock as of now. The cache keeps only what the feed said, so the
 * minute is worked out on every read — it advances between upstream fetches
 * and is right after a restart from the disk cache. A minute the feed sent
 * itself wins over the estimate.
 */
export function liveClock(m: Match): Match {
  if ((m.status !== 'LIVE' && m.status !== 'HT') || !m.startTime) return m;
  const est = estimateClock(Date.now() - new Date(m.startTime).getTime());
  if (est.stale) return { ...m, status: 'FINISHED', minute: undefined };
  if (m.status === 'HT' || m.minute !== undefined) return m;
  return est.halfTime ? { ...m, status: 'HT', minute: undefined } : { ...m, minute: est.minute };
}

// ---------------------------------------------------------------------------
// Duplicate fixtures. The feed often lists one match twice from different
// sources — "Avaí FC v Ceara" and "Avai v Ceara", "Manchester City Women v
// Arsenal Women" and "Manchester City (W) v Arsenal (W)" — each with its own
// score, kickoff and streams. Shown separately they disagree with each other,
// so they are merged into one fixture.

// Dropped when comparing names: club-type affixes that one source writes and
// another leaves out.
const NAME_NOISE = new Set(['fc', 'cf', 'sc', 'afc', 'ac', 'fk', 'cd', 'sd', 'ud', 'cp', 'club', 'de', 'the', 'sk', 'bk', 'if', 'ssc', 'ca', 'cs', 'as', 'us', 'rc', 'sv', 'nk', 'hnk', 'ks', 'fbc', 'calcio']);
// Marks a women's side: "W", "(W)", "Women", "Ladies", Vietnamese "Nữ" / "phụ nữ".
const WOMEN_MARKERS = new Set(['w', 'women', 'womens', 'woman', 'ladies', 'fem', 'femenino', 'feminino', 'femminile', 'feminin', 'frauen', 'dames', 'nu', 'phu']);
// Marks a different side of the same club, so "Karlovy Vary" ≠ "Karlovy Vary B".
const RESERVE_MARKER = /^(b|c|ii|iii|\d+|u\d{2}|reserves?|youth|olympic|academy|juniors?)$/;

interface TeamKey { tokens: string[]; women: boolean }

function teamKey(name: string): TeamKey {
  const words = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map(w => (w === 'utd' ? 'united' : w));
  const women = words.some(w => WOMEN_MARKERS.has(w));
  return { tokens: words.filter(w => !NAME_NOISE.has(w) && !WOMEN_MARKERS.has(w)), women };
}

// Same side: identical names once the noise is gone, one name extending the
// other with a word that is not a reserve/youth marker ("Hartlepool" /
// "Hartlepool United"), or one name led by a short club prefix the other
// leaves out ("VfB Stuttgart" / "Stuttgart", "TSG Hoffenheim" / "Hoffenheim").
function sameTeam(a: TeamKey, b: TeamKey): boolean {
  if (a.women !== b.women || !a.tokens.length || !b.tokens.length) return false;
  const [short, long] = a.tokens.length <= b.tokens.length ? [a.tokens, b.tokens] : [b.tokens, a.tokens];
  if (short.join(' ') === long.join(' ')) return true;
  if (short.join('').length < 4) return false;
  if (short.every((t, i) => long[i] === t)) return long.slice(short.length).every(t => !RESERVE_MARKER.test(t));
  const lead = long.length - short.length;
  return short.join('').length >= 5 && short.every((t, i) => long[lead + i] === t)
    && long.slice(0, lead).every(t => /^[a-z]{2,3}$/.test(t));
}

// Sources disagree on kickoff by up to an hour or two (timezone slips).
const SAME_FIXTURE_WINDOW_MS = 3 * 60 * 60 * 1000;

const statusRank = (s: MatchStatus) => (s === 'LIVE' || s === 'HT' ? 2 : s === 'FINISHED' ? 1 : 0);
const inCatalog = (m: Match) => LEAGUE_CATALOG.some(c => c.id === m.league.id);

/**
 * One fixture per real match. Names, league and kickoff come from the best
 * listing (a catalog competition, then the most streams); the status is the
 * most advanced any listing reports and the score the highest-scoring one —
 * a lagging source never shows fewer goals than a current one. Streams are
 * pooled. The id is the smallest member id, so it stays put while the same
 * listings keep appearing; `aliases` maps every member id to it.
 */
export function mergeDuplicates(matches: Match[], aliases: Map<string, string>): Match[] {
  const keys = matches.map(m => ({ home: teamKey(m.homeTeam.name), away: teamKey(m.awayTeam.name), t: new Date(m.startTime).getTime() }));
  const groupOf = matches.map((_, i) => i);
  for (let i = 0; i < matches.length; i++) {
    if (groupOf[i] !== i) continue;
    for (let j = i + 1; j < matches.length; j++) {
      if (groupOf[j] !== j) continue;
      const a = keys[i], b = keys[j];
      if (!Number.isFinite(a.t) || !Number.isFinite(b.t) || Math.abs(a.t - b.t) > SAME_FIXTURE_WINDOW_MS) continue;
      if (sameTeam(a.home, b.home) && sameTeam(a.away, b.away)) groupOf[j] = i;
    }
  }

  const groups = new Map<number, Match[]>();
  matches.forEach((m, i) => (groups.get(groupOf[i]) ?? groups.set(groupOf[i], []).get(groupOf[i])!).push(m));

  const out: Match[] = [];
  for (const members of groups.values()) {
    if (members.length === 1) {
      out.push(members[0]);
      continue;
    }
    const primary = [...members].sort((a, b) =>
      Number(inCatalog(b)) - Number(inCatalog(a)) ||
      b.streams.length - a.streams.length ||
      Number(Boolean(b.homeTeam.logo && b.awayTeam.logo)) - Number(Boolean(a.homeTeam.logo && a.awayTeam.logo)) ||
      a.id.localeCompare(b.id)
    )[0];
    const topRank = Math.max(...members.map(m => statusRank(m.status)));
    const current = members.filter(m => statusRank(m.status) === topRank);
    const scorer = current.reduce((best, m) => (m.homeScore + m.awayScore > best.homeScore + best.awayScore ? m : best),
      current.includes(primary) ? primary : current[0]);
    const id = members.map(m => m.id).sort()[0];

    const seen = new Set<string>();
    const streams = [primary, ...members.filter(m => m !== primary)]
      .flatMap(m => m.streams)
      .filter(s => !seen.has(s.url) && Boolean(seen.add(s.url)))
      .map((s, i) => ({ ...s, id: `rapid-server-${id}-${i + 1}` }));

    for (const m of members) aliases.set(m.id, id);
    out.push({
      ...primary,
      id,
      status: scorer.status,
      minute: scorer.minute,
      homeScore: scorer.homeScore,
      awayScore: scorer.awayScore,
      streams,
    });
  }
  return out;
}

const ESPN_PREFIX = 'espn-';

/**
 * The week ahead as GoalStream fixtures (no streams), leaving out the games
 * the feed already lists. A game the feed has picked up keeps its ESPN id as
 * an alias of the feed's, so a link or open page from before still works.
 */
export function weekAheadMatches(listed: Match[], ahead: EspnFixture[], aliases: Map<string, string>): Match[] {
  const keys = listed.map(m => ({ id: m.id, home: teamKey(m.homeTeam.name), away: teamKey(m.awayTeam.name), t: new Date(m.startTime).getTime() }));
  const out: Match[] = [];
  for (const f of ahead) {
    const id = opaqueMatchId(`${ESPN_PREFIX}${f.id}`);
    const home = teamKey(f.home.name);
    const away = teamKey(f.away.name);
    const t = Date.parse(f.startTime);
    const same = keys.find(k => Number.isFinite(k.t) && Math.abs(k.t - t) <= SAME_FIXTURE_WINDOW_MS && sameTeam(k.home, home) && sameTeam(k.away, away));
    if (same) {
      aliases.set(id, same.id);
      continue;
    }
    const league = describeLeague(f.league);
    const side = (s: EspnFixture['home']) => ({
      id: slugify(s.name),
      name: s.name,
      shortName: (s.abbreviation || toShortName(s.name)).slice(0, 4).toUpperCase(),
      logo: s.logo || NO_LOGO,
    });
    out.push({
      id,
      league: { id: league.id, name: league.name, code: league.code, logo: '', country: league.country },
      homeTeam: side(f.home),
      awayTeam: side(f.away),
      homeScore: 0,
      awayScore: 0,
      status: 'UPCOMING',
      startTime: f.startTime,
      venue: f.venue || 'TBA',
      streams: [],
    });
  }
  return out;
}

// A live match that drops out of the feed has usually just ended; it stays
// listed as full-time with its last score for this long, so a result does
// not vanish the moment the final whistle goes. Only a game that had been
// running long enough to be over counts — an early drop-out is just dropped.
const ENDED_KEEP_MS = 4 * 60 * 60 * 1000;
const ENDED_MIN_ELAPSED_MS = 80 * 60 * 1000;
interface EndedMatch { match: Match; endedAt: number }

// Live minute from the feed: a number, a numeric string ("67") or stoppage
// time ("45+2", counted as 45); anything else is unknown.
function parseMinute(value: number | string | null | undefined): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? Math.floor(value) : undefined;
  if (typeof value !== 'string') return undefined;
  const m = /^\s*(\d{1,3})/.exec(value);
  return m ? Number(m[1]) : undefined;
}

// Kickoff as an ISO string. `kickoff` carries its own UTC offset and wins.
// Without it the feed's `date` + `time` are read in this server's timezone
// (the API localises `time` to the caller — it is "HH:mm" in the docs and
// "HH:mm:ss" in practice); a missing date means today. An unparseable value
// comes back as '' so the UI shows "TBD" instead of "Invalid Date".
function resolveKickoff(item: RapidApiMatchItem): string {
  const epoch = Number(item.match_time);
  if (Number.isFinite(epoch) && epoch > 0) {
    const ms = epoch < 10_000_000_000 ? epoch * 1000 : epoch;
    return new Date(ms).toISOString();
  }

  const fromKickoff = item.kickoff ? new Date(item.kickoff) : null;
  if (fromKickoff && !Number.isNaN(fromKickoff.getTime())) return fromKickoff.toISOString();

  const time = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec((item.time || '').trim());
  if (!time) return '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test((item.date || '').trim()) ? item.date!.trim() : localDateString(new Date());
  const local = new Date(`${date}T${time[1].padStart(2, '0')}:${time[2]}:${time[3] ?? '00'}`);
  return Number.isNaN(local.getTime()) ? '' : local.toISOString();
}

// "https://player.example/?url=https://cdn/…/index.m3u8" → the inner playlist.
function unwrapStreamUrl(url: string): string {
  try {
    const parsed = new URL(url);
    for (const key of ['url', 'src', 'stream', 'm3u8', 'link']) {
      const inner = parsed.searchParams.get(key);
      if (inner && /^https?:\/\//i.test(inner)) return inner;
    }
  } catch {
    // Not a parseable URL; use as-is.
  }
  return url;
}

// The API serves HLS, so only a plain media file is treated as non-HLS.
function looksLikeHls(url: string): boolean {
  if (/\.m3u8?(\?|#|$)/i.test(url)) return true;
  if (/\.mpd(\?|#|\||$)/i.test(url)) return false;
  return !/\.(mp4|webm|ogv|mov|mkv|flv)(\?|#|$)/i.test(url);
}

/** Keep only string header values with sane names, capped in size. */
function cleanHeaders(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(k) || v.length > 1024) continue;
    out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

function serverStreams(servers: RapidApiStreamServer[] | undefined, matchId: string): StreamLink[] {
  if (!Array.isArray(servers)) return [];
  const seen = new Set<string>();
  return servers
    .map((server, index): StreamLink | null => {
      const rawUrl = (server?.url || '').trim();
      if (!/^https?:\/\//i.test(rawUrl) || seen.has(rawUrl)) return null;
      seen.add(rawUrl);
      const playlistUrl = unwrapStreamUrl(rawUrl);
      const type = (server.type || '').toLowerCase();
      return {
        id: `rapid-server-${matchId}-${index + 1}`,
        name: server.name?.trim() || `Stream ${index + 1}`,
        server: type === 'drm' ? 'RapidAPI DRM Stream' : 'RapidAPI Stream Network',
        quality: 'Auto',
        language: 'English',
        url: playlistUrl,
        isHls: looksLikeHls(playlistUrl),
        status: 'online',
        embedUrl: rawUrl !== playlistUrl ? rawUrl : undefined,
        // Request headers the CDN expects (e.g. Referer / Origin / User-Agent for
        // "referer"-type servers). Browsers cannot set these; the mobile app can.
        headers: cleanHeaders(server.header),
        streamType: type || undefined,
      };
    })
    .filter((link): link is StreamLink => Boolean(link));
}

function localDateString(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// The docs list the match id as "for future use", so a fixture without one
// still needs a stable key: the same pairing on the same day maps to the same
// id across refreshes, which keeps favourites and open match pages attached.
function fallbackMatchId(item: RapidApiMatchItem, startTime: string): string {
  const day = startTime ? startTime.slice(0, 10) : item.date || 'tbd';
  const league = item.league_name || item.league || 'intl';
  const home = item.home_team_name || item.home_name || 'home';
  const away = item.away_team_name || item.away_name || 'away';
  const time = item.match_time || (startTime ? startTime.slice(11, 16) : item.time) || 'tbd';
  return slugify(`${league}-${home}-vs-${away}-${day}-${time}`);
}

export class RapidApiFootballService {
  // Read per use, not in the constructor: the key can be replaced on
  // /admin/settings while the server runs.
  private get apiKey() { return settings.get('RAPIDAPI_KEY').trim(); }
  private get apiHost() { return settings.get('RAPIDAPI_HOST').trim(); }
  private cache: Map<string, { data: unknown; timestamp: number }> = new Map();
  // Concurrent requests for the same endpoint share one upstream call — the
  // first page load fires matches, leagues and status at the same instant.
  private inFlight: Map<string, Promise<unknown>> = new Map();
  private lastError: string | null = null;
  // Old id → id of the merged fixture it now belongs to (see mergeDuplicates).
  private aliases: Map<string, string> = new Map();
  // Matches that were live and have dropped out of the feed, by id.
  private ended: Map<string, EndedMatch> = new Map();
  // The full fixture list and the live-only list, as mapped (see getRapidMatches).
  private base: { raw: Match[]; at: number } | null = null;
  private live: { raw: Match[]; at: number; complete: boolean } | null = null;
  private budget: QuotaBudget;
  // Key and host the counters belong to (see settingsChanged); set once settings load.
  private credentials: string | null = null;
  // Open sites and apps right now (feedHub). Live scores are fetched only while there is one.
  private viewers = 0;
  // Failed refreshes in a row, and when the next try is allowed.
  private failures = 0;
  private retryAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly now: () => number;
  private readonly fetchImpl: typeof fetch;
  private readonly diskCache: string | null;
  private readonly upcoming: (now: number) => EspnFixture[];

  /**
   * Options exist for tests: a fake clock, a fake upstream, no disk cache and
   * no ESPN lookup. The server uses the defaults.
   */
  constructor(opts: {
    now?: () => number;
    fetch?: typeof fetch;
    diskCache?: string | null;
    upcoming?: (now: number) => EspnFixture[];
  } = {}) {
    this.now = opts.now ?? Date.now;
    this.fetchImpl = opts.fetch ?? ((...args) => fetch(...args));
    this.diskCache = opts.diskCache === undefined ? DISK_CACHE : opts.diskCache;
    this.upcoming = opts.upcoming ?? weekAhead;
    this.budget = new QuotaBudget(this.now);
    if (!this.apiKey) {
      console.warn('[RapidAPI] RAPIDAPI_KEY is not set — no fixtures can be loaded until it is.');
    }
    if (!fetchEnabled()) {
      console.warn('[RapidAPI] RAPIDAPI_FETCH=false — serving the last saved fixtures; RapidAPI is never called.');
    }
    this.loadDiskCache();
  }

  // ── Scheduling ──────────────────────────────────────────────────────────
  // RapidAPI is called from schedule() only. Everything that reads fixtures
  // (pages, the app, the live feed, the stream centre, the monitor, admin)
  // reads the stored copy, so the number of visitors never changes the
  // number of requests:
  //   full list    every FEED_REFRESH_SECONDS, whether or not anyone is on the site
  //   live scores  every LIVE_REFRESH_SECONDS, only while someone is watching
  //                and a game is live or about to kick off
  // A failed refresh waits 1, 2, 5, then 10 minutes before the next try, and
  // a nearly used-up plan stretches every interval.

  /** Starts the scheduler (server.ts). Safe to call twice. */
  public start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.schedule(), SCHEDULE_TICK_MS);
    this.timer.unref?.();
    void this.schedule();
  }

  public stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * How many sites and apps are open (feedHub, on every connect and
   * disconnect). When the first one arrives, live scores older than
   * LIVE_REFRESH_SECONDS are fetched at once, so nobody sees old ones.
   */
  public viewersChanged(count: number): Promise<void> {
    const before = this.viewers;
    this.viewers = Math.max(0, count);
    return before === 0 && this.viewers > 0 ? this.schedule() : Promise.resolve();
  }

  /** Fetches whatever is due. The only path to RapidAPI besides the admin key test. */
  public schedule(): Promise<void> {
    if (!this.apiKey || !fetchEnabled()) return Promise.resolve();
    const running = this.inFlight.get(FIXTURES_ENDPOINT);
    if (running) return running as Promise<void>;
    const now = this.now();
    if (now < this.retryAt) return Promise.resolve();
    const stretch = this.budget.low(QUOTA_LOW_SHARE) ? QUOTA_LOW_STRETCH : 1;
    const baseDue = !this.base || now - this.base.at >= feedRefreshMs() * stretch;
    const liveDue = this.liveWanted(now) && now - this.lastLiveAt() >= liveRefreshMs() * stretch;
    if (!baseDue && !liveDue) return Promise.resolve();
    const request = this.refresh(baseDue, liveDue).finally(() => this.inFlight.delete(FIXTURES_ENDPOINT));
    this.inFlight.set(FIXTURES_ENDPOINT, request);
    return request;
  }

  // The full list carries live scores too (live games come first), so it counts as a live refresh.
  private lastLiveAt() {
    return Math.max(this.base?.at ?? 0, this.live?.at ?? 0);
  }

  /** Someone is watching, and a game is live or within its kickoff window. */
  private liveWanted(now: number): boolean {
    if (this.viewers <= 0) return false;
    const nearKickoff = (iso: string) => {
      const t = Date.parse(iso);
      return Number.isFinite(t) && t - now <= KICKOFF_BEFORE_MS && now - t <= KICKOFF_AFTER_MS;
    };
    const listed = (this.cache.get(FIXTURES_ENDPOINT)?.data as Match[] | undefined) ?? [];
    if (listed.some(m => {
      const s = liveClock(m).status;
      return s === 'LIVE' || s === 'HT' || (s === 'UPCOMING' && nearKickoff(m.startTime));
    })) return true;
    return this.upcoming(now).some(f => nearKickoff(f.startTime));
  }

  /** What the admin pages show about the schedule. */
  public scheduleInfo() {
    const now = this.now();
    return {
      fetchEnabled: fetchEnabled(),
      viewers: this.viewers,
      liveActive: this.liveWanted(now),
      fullEverySeconds: feedRefreshMs() / 1000,
      liveEverySeconds: liveRefreshMs() / 1000,
      nextFullAt: this.base ? new Date(Math.max(this.base.at + feedRefreshMs(), this.retryAt, now)).toISOString() : null,
      retryAt: this.retryAt > now ? new Date(this.retryAt).toISOString() : null,
    };
  }

  public async getStatus(): Promise<ApiStatus> {
    const hasKey = Boolean(this.apiKey && this.apiKey.trim().length > 0);
    const matches = await this.feedMatches();
    const liveCount = matches.filter(m => m.status === 'LIVE' || m.status === 'HT').length;
    const feed = this.cache.get(FIXTURES_ENDPOINT);
    return {
      hasRapidApiKey: hasKey,
      rapidApiHost: this.apiHost,
      mode: hasKey ? 'rapidapi-connected' : 'no-api-key',
      serverTime: new Date().toISOString(),
      liveMatchesCount: liveCount,
      totalMatchesCount: matches.length,
      feedUpdatedAt: feed && feed.timestamp ? new Date(feed.timestamp).toISOString() : null,
      upstreamError: !hasKey
        ? 'No RapidAPI key is set — add one on /admin/settings or in .env'
        : this.lastError ?? (this.budget.exhausted() ? 'The RapidAPI plan has no requests left until it resets — showing the last scores' : null),
      quota: this.budget.info(),
      schedule: this.scheduleInfo(),
    };
  }

  private loadDiskCache() {
    if (!this.diskCache) return;
    try {
      if (!fs.existsSync(this.diskCache)) return;
      const saved = JSON.parse(fs.readFileSync(this.diskCache, 'utf8')) as { data: unknown; timestamp: number; baseAt?: number; liveAt?: number; ended?: [string, EndedMatch][]; aliases?: [string, string][] };
      if (saved && saved.data && typeof saved.timestamp === 'number') {
        this.cache.set(FIXTURES_ENDPOINT, { data: saved.data, timestamp: saved.timestamp });
        // The saved list stands in for the full list until the next scheduled
        // refresh, and keeps the times of the last full and live fetches, so a
        // restart or deploy does not call RapidAPI before they are due.
        if (Array.isArray(saved.data)) this.base = { raw: saved.data as Match[], at: saved.baseAt ?? saved.timestamp };
        if (typeof saved.liveAt === 'number') this.live = { raw: [], at: saved.liveAt, complete: false };
        if (Array.isArray(saved.ended)) this.ended = new Map(saved.ended);
        if (Array.isArray(saved.aliases)) this.aliases = new Map(saved.aliases);
        console.log(`[RapidAPI] Loaded cached fixtures from ${new Date(saved.timestamp).toISOString()}`);
      }
    } catch (err) {
      console.warn('[RapidAPI] Could not read the disk cache:', err);
    }
  }

  private saveDiskCache(entry: { data: unknown; timestamp: number }) {
    if (!this.diskCache) return;
    try {
      fs.mkdirSync(path.dirname(this.diskCache), { recursive: true });
      fs.writeFileSync(this.diskCache, JSON.stringify({ ...entry, baseAt: this.base?.at, liveAt: this.live?.at, ended: [...this.ended], aliases: [...this.aliases] }));
    } catch (err) {
      console.warn('[RapidAPI] Could not write the disk cache:', err);
    }
  }

  /** One upstream call: the body on success, null on any failure (never a stale copy). */
  private async fetchFresh<T>(endpoint: string): Promise<T | null> {
    // The plan is used up: calling now would only earn a 429.
    if (this.budget.exhausted() || !fetchEnabled()) return null;
    this.credentials ??= `${this.apiKey}@${this.apiHost}`;
    const url = `https://${this.apiHost}${endpoint}`;
    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        headers: {
          'x-rapidapi-key': this.apiKey,
          'x-rapidapi-host': this.apiHost,
          Accept: 'application/json',
        },
        // A hung upstream must not stall the feed snapshot; the stale copy is served instead.
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      this.budget.observe(response.headers, response.status);
      apiCalls.countUpstream(endpoint, !response.ok);

      if (!response.ok) {
        // RapidAPI explains 401/403 in the body ("Invalid API key", "You are
        // not subscribed to this API"); that is what the sidebar should say.
        const detail = await this.readErrorMessage(response);
        this.lastError = `RapidAPI returned ${response.status}${detail ? `: ${detail}` : ` ${response.statusText}`}`;
        console.warn(`[RapidAPI] ${endpoint} → ${this.lastError}`);
        return null;
      }

      const data = (await response.json()) as T;
      const entry = { data, timestamp: this.now() };
      this.cache.set(endpoint, entry);
      this.lastError = null;
      return data;
    } catch (err) {
      apiCalls.countUpstream(endpoint, true);
      const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      this.lastError = timedOut
        ? `RapidAPI did not answer within ${UPSTREAM_TIMEOUT_MS / 1000}s`
        : err instanceof Error ? err.message : String(err);
      console.error(`[RapidAPI Error] Failed to fetch ${endpoint}:`, this.lastError);
      return null;
    }
  }

  /**
   * The credentials changed. Forget the old error and mark every cached entry
   * as expired, so the next request goes upstream with the new key. The data
   * itself is kept as the stale fallback in case the new key fails too.
   */
  public settingsChanged() {
    // Saving unrelated settings (ads, intervals…) must not spend the plan on
    // an immediate full refresh; only new credentials do.
    const credentials = `${this.apiKey}@${this.apiHost}`;
    if (credentials === this.credentials) return;
    this.credentials = credentials;
    this.lastError = null;
    for (const entry of this.cache.values()) entry.timestamp = 0;
    if (this.base) this.base.at = 0;
    if (this.live) this.live.at = 0;
    // A new key is a new plan with its own counters, and no failures yet:
    // the scheduler fetches with it on its next tick.
    this.budget = new QuotaBudget(this.now);
    this.failures = 0;
    this.retryAt = 0;
  }

  /**
   * Try a key without saving or caching anything — one request for page 1 of
   * /matches, which is what a real refresh starts with.
   */
  public async testConnection(key: string, host: string): Promise<{ ok: boolean; status: number; message: string; matches: number; pages: number }> {
    try {
      const response = await fetch(`https://${host}${FIXTURES_ENDPOINT}?page=1`, {
        headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': host, Accept: 'application/json' },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      apiCalls.countUpstream('/matches?status=key-test', !response.ok);
      if (!response.ok) {
        const detail = await this.readErrorMessage(response);
        return { ok: false, status: response.status, message: detail || response.statusText, matches: 0, pages: 0 };
      }
      const body = (await response.json()) as RapidApiMatchesResponse | RapidApiMatchItem[];
      const list = Array.isArray(body) ? body : body?.matches ?? body?.result ?? body?.data;
      const pages = Array.isArray(body) ? 1 : Number(body?.pagination?.totalPages) || 1;
      return { ok: true, status: response.status, message: 'Key accepted', matches: Array.isArray(list) ? list.length : 0, pages };
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      return { ok: false, status: 0, message: timedOut ? 'RapidAPI did not answer in time' : err instanceof Error ? err.message : String(err), matches: 0, pages: 0 };
    }
  }

  private async readErrorMessage(response: Response): Promise<string> {
    try {
      const text = (await response.text()).trim();
      if (!text) return '';
      try {
        const body = JSON.parse(text) as { message?: unknown; error?: unknown };
        const msg = body.message ?? body.error;
        if (typeof msg === 'string' && msg.trim()) return msg.trim();
      } catch {
        // Not JSON; fall through to the raw text.
      }
      return text.length > 160 ? `${text.slice(0, 157)}…` : text;
    } catch {
      return '';
    }
  }

  private mapRapidMatch(item: RapidApiMatchItem): Match {
    const leagueName = (item.league_name || item.league || '').trim() || 'International';
    const homeName = cleanTeamName((item.home_team_name || item.home_name || '').trim()) || 'Home Team';
    const awayName = cleanTeamName((item.away_team_name || item.away_name || '').trim()) || 'Away Team';
    const status = mapStatus(item.match_status || item.status, item.currentMinutes);
    const [scoreHome, scoreAway] = parseScore(item.score);
    const homeScore = item.homeTeamScore !== undefined ? toScore(item.homeTeamScore) : scoreHome;
    const awayScore = item.awayTeamScore !== undefined ? toScore(item.awayTeamScore) : scoreAway;
    const startTime = resolveKickoff(item);

    // Only a minute the feed sent is stored; the API usually sends none, and
    // liveClock() estimates it from kickoff each time the list is read.
    const minute = status === 'LIVE' ? parseMinute(item.currentMinutes) : undefined;

    const league = describeLeague(leagueName);
    // The id the API sent, or one generated from the fixture when it sent none.
    const rapidApiId = item.id !== undefined && item.id !== null && String(item.id).trim() ? String(item.id).trim() : undefined;
    // Opaque public id (server/matchId.ts); the upstream key never leaves the server.
    const matchId = opaqueMatchId(`${RAPID_PREFIX}${rapidApiId ?? fallbackMatchId(item, startTime)}`);

    return {
      id: matchId,
      league: {
        id: league.id,
        name: league.name,
        code: league.code,
        // The feed's own league logo; leagueLogo() picks what is shown when serving.
        logo: (item.league_logo || '').trim(),
        country: league.country,
      },
      homeTeam: {
        id: slugify(homeName),
        name: homeName,
        shortName: toShortName(homeName),
        logo: (item.home_team_logo || item.home_flag || '').trim() || NO_LOGO,
      },
      awayTeam: {
        id: slugify(awayName),
        name: awayName,
        shortName: toShortName(awayName),
        logo: (item.away_team_logo || item.away_flag || '').trim() || NO_LOGO,
      },
      homeScore,
      awayScore,
      status,
      minute,
      startTime,
      venue: 'TBA',
      streams: serverStreams(item.servers, matchId),
    };
  }

  /**
   * The fixtures as of the last refresh. Reading never calls RapidAPI — the
   * scheduler (schedule()) keeps this copy fresh. Only on a cold start, with
   * no saved copy yet, does a read wait for the first fetch already running.
   *
   * Two lists are kept: the full fixture list (GET /matches, up to
   * RAPIDAPI_MAX_PAGES pages of 20, live games first) and the live list
   * (GET /matches?status=live, one page for up to 20 live games). The live
   * list is laid over the full one, so scores move quickly while viewers are
   * on the site.
   */
  private async getRapidMatches(): Promise<Match[] | null> {
    if (!this.cache.has(FIXTURES_ENDPOINT)) {
      const running = this.inFlight.get(FIXTURES_ENDPOINT);
      if (running) await running;
    }
    return (this.cache.get(FIXTURES_ENDPOINT)?.data as Match[] | undefined) ?? null;
  }

  private async refresh(baseDue: boolean, liveDue: boolean) {
    // The full list comes first only when there is none or it is very old;
    // otherwise live scores get the plan's requests first.
    const baseUrgent = !this.base?.raw.length || this.now() - this.base.at >= BASE_URGENT_MS;
    let changed = false;
    let failed = false;

    const refreshBase = async () => {
      const result = await this.fetchPages(FIXTURES_ENDPOINT + '?', maxPages());
      if (!result) { failed = true; return; }
      this.base = { raw: result.items, at: this.now() };
      changed = true;
    };
    const refreshLive = async () => {
      const result = await this.fetchPages(`${FIXTURES_ENDPOINT}?status=live&`, LIVE_MAX_PAGES, true);
      if (!result) { failed = true; return; }
      this.live = { raw: result.items, at: this.now(), complete: result.complete };
      changed = true;
    };

    if (baseDue && baseUrgent) await refreshBase();
    else {
      if (liveDue) await refreshLive();
      if (baseDue && !failed) await refreshBase();
    }
    if (changed) this.compose();
    if (failed) {
      // Back off: 1, 2, 5, then every 10 minutes until a refresh works again.
      this.retryAt = this.now() + RETRY_STEPS_MS[Math.min(this.failures, RETRY_STEPS_MS.length - 1)];
      this.failures += 1;
    } else {
      this.failures = 0;
      this.retryAt = 0;
    }
  }

  /**
   * Every page of one listing, mapped. Null when the first page fails; a
   * later page that fails leaves the result marked incomplete.
   */
  private async fetchPages(prefix: string, cap: number, allowEmpty = false): Promise<{ items: Match[]; complete: boolean } | null> {
    const first = await this.fetchFresh<RapidApiMatchesResponse | RapidApiMatchItem[]>(`${prefix}page=1`);
    const rawList = Array.isArray(first) ? first : first?.result ?? first?.data ?? first?.matches;
    if (!Array.isArray(rawList) || (!allowEmpty && rawList.length === 0)) return null;
    const rawItems = [...rawList];
    const pagination = Array.isArray(first) ? null : first?.pagination;
    const totalPages = Number(pagination?.totalPages) || 1;
    let page = Number(pagination?.page) || 1;
    let complete = !pagination?.hasNext;
    let hasNext = Boolean(pagination?.hasNext) && page < Math.min(totalPages, cap);

    while (hasNext) {
      page += 1;
      const pageData = await this.fetchFresh<RapidApiMatchesResponse>(`${prefix}page=${page}`);
      const pageList = pageData?.matches ?? pageData?.result ?? pageData?.data;
      if (!Array.isArray(pageList)) break;
      rawItems.push(...pageList);
      complete = !pageData?.pagination?.hasNext;
      hasNext = Boolean(pageData?.pagination?.hasNext) && page < Math.min(totalPages, cap);
    }

    // A fixture needs both team names to mean anything; the id is optional
    // (the docs list it as "for future use"), so it is not a reason to drop one.
    const items: Match[] = [];
    for (const item of rawItems as RapidApiMatchItem[]) {
      if (!item || typeof item !== 'object') continue;
      if (!(item.home_team_name || item.home_name) || !(item.away_team_name || item.away_name)) continue;
      try {
        items.push(this.mapRapidMatch(item));
      } catch (err) {
        console.warn('[RapidAPI] Skipping a fixture that could not be mapped:', err);
      }
    }
    return { items, complete };
  }

  /**
   * The full list with the live list laid over it, when the live list is the
   * newer of the two: its matches replace theirs (fresher score, status and
   * streams), and — when every live page was read — a match the full list
   * still calls live but the live list no longer has is dropped, so it is
   * recorded as ended. Then duplicates are merged and the result cached.
   */
  private compose() {
    const base = this.base?.raw ?? [];
    const overlay = this.live && (!this.base || this.live.at >= this.base.at) ? this.live : null;
    let list = base;
    if (overlay) {
      const liveIds = new Set(overlay.raw.map(m => m.id));
      list = [
        ...base.filter(m => !liveIds.has(m.id) && !(overlay.complete && (m.status === 'LIVE' || m.status === 'HT'))),
        ...overlay.raw,
      ];
    }
    const matches = mergeDuplicates(list, this.aliases);
    this.trackEnded((this.cache.get(FIXTURES_ENDPOINT)?.data as Match[] | undefined) ?? [], matches);
    // Aliases only matter while an old link or open page may still use them.
    if (this.aliases.size > 5000) this.aliases = new Map([...this.aliases].slice(-2500));
    const entry = { data: matches, timestamp: Math.max(this.base?.at ?? 0, overlay?.at ?? 0) };
    this.cache.set(FIXTURES_ENDPOINT, entry);
    this.saveDiskCache(entry);
  }

  /**
   * A previous live match missing from the fresh feed has ended: it is kept
   * as full-time with its last score. One that reappears is the feed's again.
   */
  private trackEnded(previous: Match[], fresh: Match[]) {
    const now = this.now();
    const freshIds = new Set(fresh.map(m => m.id));
    const resolve = (id: string) => this.aliases.get(id) ?? id;
    for (const id of [...this.ended.keys()]) {
      if (freshIds.has(resolve(id)) || now - this.ended.get(id)!.endedAt > ENDED_KEEP_MS) this.ended.delete(id);
    }
    for (const m of previous) {
      if (m.status !== 'LIVE' && m.status !== 'HT') continue;
      if (freshIds.has(resolve(m.id)) || this.ended.has(m.id)) continue;
      const kickoff = new Date(m.startTime).getTime();
      // After a long outage the previous list is old; its games ended long ago.
      if (!Number.isFinite(kickoff) || now - kickoff < ENDED_MIN_ELAPSED_MS || now - kickoff > 2 * ENDED_KEEP_MS) continue;
      this.ended.set(m.id, { match: { ...m, status: 'FINISHED', minute: undefined, streams: [] }, endedAt: now });
    }
  }

  /**
   * Every fixture as of now: the feed (or its last cached copy) with the live
   * clock applied, plus the recently-ended ones, plus the week ahead from
   * ESPN (espnFixtures.ts) that the feed does not list yet. Everything the
   * site and the app show — lists, counts, leagues, clubs — is built from
   * this one list, so a match reads the same everywhere.
   */
  private async feedMatches(): Promise<Match[]> {
    const feed = ((await this.getRapidMatches()) ?? []).map(liveClock);
    const ids = new Set(feed.map(m => m.id));
    const now = this.now();
    const ended = [...this.ended.values()]
      .filter(e => !ids.has(e.match.id) && now - e.endedAt <= ENDED_KEEP_MS)
      .map(e => e.match);
    const listed = [...feed, ...ended];
    const ahead = weekAheadMatches(listed, this.upcoming(now), this.aliases);
    // Logos that load: club crests repaired (teamLogos.ts), league logos chosen.
    return fixTeamLogos([...listed, ...ahead]).map(m => {
      const logo = leagueLogo(m);
      return logo === m.league.logo ? m : { ...m, league: { ...m.league, logo } };
    });
  }

  public async getMatches(params: {
    status?: 'live' | 'upcoming' | 'all';
    league?: string;
    search?: string;
  }): Promise<Match[]> {
    // Every fixture comes from the feed (or its last cached copy); nothing is invented.
    // A cached copy can be hours old when upstream is failing, so "live"
    // games that kicked off long ago are shown as finished, not live at 90'.
    let matches: Match[] = await this.feedMatches();

    // Apply filtering
    if (params.status === 'live') {
      matches = matches.filter(m => m.status === 'LIVE' || m.status === 'HT');
    } else if (params.status === 'upcoming') {
      matches = matches.filter(m => m.status === 'UPCOMING');
    }

    if (params.league && params.league !== 'all') {
      const qLeague = params.league.toLowerCase();
      matches = matches.filter(m =>
        m.league.id.toLowerCase() === qLeague ||
        m.league.code.toLowerCase() === qLeague ||
        m.league.name.toLowerCase().includes(qLeague)
      );
    }

    if (params.search && params.search.trim().length > 0) {
      const q = params.search.toLowerCase();
      matches = matches.filter(m =>
        m.homeTeam.name.toLowerCase().includes(q) ||
        m.awayTeam.name.toLowerCase().includes(q) ||
        m.league.name.toLowerCase().includes(q) ||
        m.venue.toLowerCase().includes(q)
      );
    }

    // Live first, then upcoming soonest-first, then finished most-recent-first.
    // A fixture with no known kickoff sorts after the ones with one.
    const rank: Record<MatchStatus, number> = { LIVE: 0, HT: 0, UPCOMING: 1, FINISHED: 2 };
    const kickoffMs = (m: Match, unknown: number) => {
      const t = new Date(m.startTime).getTime();
      return Number.isNaN(t) ? unknown : t;
    };
    return matches.sort((a, b) => {
      const r = rank[a.status] - rank[b.status];
      if (r !== 0) return r;
      const unknown = a.status === 'FINISHED' ? -Infinity : Infinity;
      const ta = kickoffMs(a, unknown);
      const tb = kickoffMs(b, unknown);
      if (ta === tb) return a.homeTeam.name.localeCompare(b.homeTeam.name);
      return a.status === 'FINISHED' ? tb - ta : ta - tb;
    });
  }

  // Competitions are derived from whatever the feed is carrying right now, so
  // every league that has a fixture is listed — with counts — rather than a
  // fixed handful.
  public async getLeagues(): Promise<League[]> {
    const rapidMatches = await this.feedMatches();

    const byId = new Map<string, League>();
    for (const m of rapidMatches) {
      let league = byId.get(m.league.id);
      if (!league) {
        const info = infoFor(m.league);
        league = {
          id: m.league.id,
          name: m.league.name,
          code: m.league.code,
          country: m.league.country,
          flag: info.flag,
          logo: m.league.logo,
          season: String(new Date().getFullYear()),
          totalMatches: 0,
          liveMatches: 0,
          upcomingMatches: 0,
        };
        byId.set(m.league.id, league);
      }
      league.totalMatches += 1;
      if (m.status === 'LIVE' || m.status === 'HT') league.liveMatches += 1;
      if (m.status === 'UPCOMING') league.upcomingMatches += 1;
    }

    // Every catalog competition is listed, with or without fixtures right now.
    LEAGUE_CATALOG.forEach((c, order) => {
      const league = byId.get(c.id);
      if (league) {
        Object.assign(league, { region: c.region, group: c.group, order });
        return;
      }
      byId.set(c.id, {
        id: c.id, name: c.name, code: c.code, country: c.country, flag: c.flag, logo: catalogLogo(c),
        season: String(new Date().getFullYear()),
        totalMatches: 0, liveMatches: 0, upcomingMatches: 0,
        region: c.region, group: c.group, order,
      });
    });

    // Busiest competitions first: live, then upcoming, then name.
    return [...byId.values()].sort((a, b) =>
      b.liveMatches - a.liveMatches ||
      b.upcomingMatches - a.upcomingMatches ||
      b.totalMatches - a.totalMatches ||
      a.name.localeCompare(b.name)
    );
  }

  public async getLeagueById(id: string): Promise<League | null> {
    const q = id.toLowerCase();
    const leagues = await this.getLeagues();
    return leagues.find(l => l.id.toLowerCase() === q || l.code.toLowerCase() === q) ?? null;
  }

  // Clubs are derived from the fixtures too: every side that appears in the
  // feed, with the competition it was seen in and how many fixtures it has.
  public async getTeams(leagueId?: string): Promise<Team[]> {
    const matches = await this.feedMatches();
    const byId = new Map<string, Team>();
    for (const m of matches) {
      if (leagueId && m.league.id !== leagueId.toLowerCase()) continue;
      for (const side of [m.homeTeam, m.awayTeam]) {
        let team = byId.get(side.id);
        if (!team) {
          team = {
            id: side.id,
            name: side.name,
            shortName: side.shortName,
            logo: side.logo,
            leagueId: m.league.id,
            leagueName: m.league.name,
            country: m.league.country,
            matchCount: 0,
          };
          byId.set(side.id, team);
        }
        team.matchCount += 1;
      }
    }
    return [...byId.values()].sort((a, b) => b.matchCount - a.matchCount || a.name.localeCompare(b.name));
  }

  public async getTeamById(id: string): Promise<Team | null> {
    const q = id.toLowerCase();
    return (await this.getTeams()).find(t => t.id.toLowerCase() === q) ?? null;
  }

  public async getMatchById(id: string): Promise<Match | null> {
    const allMatches = await this.getMatches({ status: 'all' });
    // Old "rapid-…" links still resolve to their match, and so does the id
    // of a listing that has since been merged into another (mergeDuplicates).
    const wanted = normalizeMatchId(id);
    const merged = this.aliases.get(wanted);
    return allMatches.find(m => m.id === wanted) ?? (merged ? allMatches.find(m => m.id === merged) : undefined) ?? null;
  }

  // Only the links the feed listed for the match are offered; a match without
  // any gets an empty list, never a placeholder stream, and costs no request.
  public async getStreamsForMatch(matchId: string): Promise<StreamLink[]> {
    if (!this.apiKey) return [];
    const match = await this.getMatchById(matchId);
    return match?.streams ?? [];
  }
}

export const rapidApiService = new RapidApiFootballService();
