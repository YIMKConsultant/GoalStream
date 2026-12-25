import fs from 'fs';
import path from 'path';
import { catalogLeagueFor } from './leagueCatalog.js';
import { domesticLeagueFor } from './leagueLogos.js';

/**
 * The coming week's fixtures of the competitions GoalStream lists, from
 * ESPN's public scoreboard (no key, no cost). The RapidAPI feed carries only
 * the current day or so; these fill in the days after, so the site and the
 * app show what is coming up all week. They carry no streams: on match day
 * the feed lists the same game and its listing takes over (rapidApi.ts
 * merges the two by clubs and kickoff, and the old id keeps working).
 *
 * One request per day — the "all" scoreboard lists every competition ESPN
 * covers for that day — so a refresh is DAYS_AHEAD + 1 requests, every
 * REFRESH_MS. Only fixtures not started yet are kept, and only in
 * competitions of the catalog or the domestic leagues (leagueCatalog.ts,
 * leagueLogos.ts). The last good copy is kept on disk, so a restart or an
 * ESPN outage never empties the week.
 *
 * ESPN does not document this endpoint. When it changes shape or fails,
 * nothing breaks: the cached week (minus games that have started) is served
 * until a refresh succeeds again.
 */

export interface EspnFixture {
  /** ESPN's event id. */
  id: string;
  /** The competition, as GoalStream's league matchers read it. */
  league: string;
  home: { name: string; abbreviation: string; logo: string };
  away: { name: string; abbreviation: string; logo: string };
  /** Kickoff, ISO. */
  startTime: string;
  venue: string;
}

const SCOREBOARD = 'https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard';
const DAYS_AHEAD = 7;
const REFRESH_MS = 3 * 60 * 60 * 1000;
const RETRY_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 20_000;
const BETWEEN_REQUESTS_MS = 1500;
const CACHE = path.join(process.cwd(), '.cache', 'espn-fixtures-v1.json');

// ESPN's names for competitions GoalStream knows under another name.
const LEAGUE_NAMES: Record<string, string> = {
  'argentine lpf': 'Argentine Primera División',
  'chilean primera': 'Chile Primera División',
  'liga auf uruguaya': 'Uruguay Primera División',
  'paraguayan primera': 'Paraguay Primera División',
  'salvadoran primera': 'El Salvador Primera División',
  'ligapro ecuador': 'LigaPro Serie A',
  'bolivian liga profesional': 'Bolivian División Profesional',
  'liga fpd': 'Costa Rican Primera División',
  'russian premier': 'Russian Premier League',
  'efl championship': 'Championship',
  'efl league two': 'League Two',
};

// Listed by ESPN but not a competition GoalStream lists (or matched to the wrong one).
const SKIP = /\bncaa|college|europa cup|players cup|\bfriendl/i;

/** "AFC Champions League Two, Group F" → the name GoalStream's matchers know; null when not one it lists. */
export function leagueName(espnName: string): string | null {
  const base = espnName.split(',')[0].trim();
  if (!base || SKIP.test(base)) return null;
  const name = LEAGUE_NAMES[base.toLowerCase()] ?? base;
  return catalogLeagueFor(name) || domesticLeagueFor(name) ? name : null;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** The fixtures in one day's scoreboard answer that have not started, in competitions GoalStream lists. */
export function parseScoreboard(data: any, now = Date.now()): EspnFixture[] {
  const out: EspnFixture[] = [];
  for (const e of Array.isArray(data?.events) ? data.events : []) {
    const c = e?.competitions?.[0];
    const status = c?.status?.type ?? e?.status?.type;
    // Scheduled only: not live, not over, not postponed or called off.
    if (status?.state !== 'pre' || /postpon|cancel|suspend|delay|abandon/i.test(str(status?.name))) continue;
    const start = Date.parse(str(c?.startDate) || str(e?.date));
    if (!Number.isFinite(start) || start <= now) continue;
    const league = leagueName(str(c?.altGameNote) || str(e?.season?.slug).replace(/^\d{4}(-\d{2})?-/, '').replace(/-/g, ' '));
    if (!league) continue;
    const side = (where: 'home' | 'away') => {
      const t = (c?.competitors ?? []).find((x: any) => x?.homeAway === where)?.team;
      return { name: str(t?.displayName) || str(t?.name), abbreviation: str(t?.abbreviation), logo: str(t?.logo) };
    };
    const home = side('home');
    const away = side('away');
    // "TBD" sides (a draw not made yet) are not a fixture to show.
    if (!home.name || !away.name || /^(tbd|tba)$/i.test(home.name) || /^(tbd|tba)$/i.test(away.name)) continue;
    out.push({
      id: str(e?.id),
      league,
      home,
      away,
      startTime: new Date(start).toISOString(),
      venue: str(c?.venue?.fullName) || str(e?.venue?.displayName),
    });
  }
  return out.filter((f) => f.id);
}

/** "20261101" for each day from yesterday (US time zones run behind UTC) to DAYS_AHEAD ahead. */
export function scoreboardDays(now = Date.now()): string[] {
  return Array.from({ length: DAYS_AHEAD + 2 }, (_, i) => new Date(now + (i - 1) * 864e5).toISOString().slice(0, 10).replace(/-/g, ''));
}

// ── The cached week ────────────────────────────────────────────────────────

let week: EspnFixture[] = [];
let fetchedAt = 0;
let failedAt = 0;
let inFlight: Promise<void> | null = null;

try {
  const saved = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  if (Array.isArray(saved?.fixtures)) {
    week = saved.fixtures;
    fetchedAt = Number(saved.fetchedAt) || 0;
  }
} catch {
  // First run: filled by the first refresh.
}

async function refresh() {
  const byId = new Map<string, EspnFixture>();
  for (const [i, day] of scoreboardDays().entries()) {
    if (i) await new Promise((r) => setTimeout(r, BETWEEN_REQUESTS_MS));
    const res = await fetch(`${SCOREBOARD}?dates=${day}&limit=500`, {
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (GoalStream fixtures)' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${day}`);
    for (const f of parseScoreboard(await res.json())) byId.set(f.id, f);
  }
  // Every day answered: the new week replaces the old one.
  week = [...byId.values()].sort((a, b) => a.startTime.localeCompare(b.startTime));
  fetchedAt = Date.now();
  try {
    fs.mkdirSync(path.dirname(CACHE), { recursive: true });
    fs.writeFileSync(CACHE, JSON.stringify({ fetchedAt, fixtures: week }));
  } catch (err) {
    console.warn('[Fixtures] Could not save the week ahead:', (err as Error).message);
  }
  console.log(`[Fixtures] Week ahead: ${week.length} fixtures from ESPN`);
}

/**
 * The fixtures from now to a week ahead that have not kicked off. Answers at
 * once from the cached copy; a refresh, when due, runs behind it. Never throws.
 */
export function weekAhead(now = Date.now()): EspnFixture[] {
  const due = now - fetchedAt > REFRESH_MS && now - failedAt > RETRY_MS;
  if (due && !inFlight) {
    inFlight = refresh()
      .catch((err) => {
        failedAt = Date.now();
        console.warn('[Fixtures] ESPN week ahead unavailable, keeping the last copy:', (err as Error).message);
      })
      .finally(() => { inFlight = null; });
  }
  const until = now + (DAYS_AHEAD + 1) * 864e5;
  return week.filter((f) => {
    const t = Date.parse(f.startTime);
    return t > now && t < until;
  });
}
