import fs from 'fs';
import path from 'path';
import type { Match } from './types.js';
import { isPlaceholderLogo } from './leagueLogos.js';

/**
 * Club crests the site and the app can actually show.
 *
 * The feed's crest for a side is often unusable: empty, the "no logo"
 * placeholder, or on a host that answers 403 to everyone. fixTeamLogos()
 * runs over every fixture list before it is served and, for such a side, uses
 *
 *   1. the same club's crest from another fixture in the feed (the feed lists
 *      many matches twice, from two sources, and usually one has the crest), or
 *   2. its crest from TheSportsDB — accepted only for an exact name match in
 *      the same country as the fixture's league, so "Aris" in a Cypriot league
 *      never gets the Greek Aris — or
 *   3. nothing, and the clients draw the club's initials.
 *
 * Both checks are slow, so they run in the background and are remembered (on
 * disk, so a restart keeps them): each crest address is fetched once to see
 * that it is a real image, and each missing club is looked up once. A list
 * served before they finish shows the feed's crest; the next one is fixed.
 */

const STATE_FILE = path.join(process.cwd(), '.cache', 'team-logos-v1.json');
const OK_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const BAD_TTL_MS = 6 * 60 * 60 * 1000;
const FOUND_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const NOT_FOUND_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const PROBE_CONCURRENCY = 4;
const LOOKUP_GAP_MS = 2500;          // TheSportsDB's free key allows about 30 lookups a minute
const TIMEOUT_MS = 8000;
const TSDB = 'https://www.thesportsdb.com/api/v1/json/3/searchteams.php?t=';

interface State {
  urls: Record<string, { ok: boolean; at: number }>;
  found: Record<string, { logo: string | null; at: number }>;
}

let state: State = { urls: {}, found: {} };
try {
  state = { ...state, ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) };
} catch {
  // First run, or an unreadable file: start empty.
}

let saveTimer: NodeJS.Timeout | null = null;
function save() {
  saveTimer ??= setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
      fs.writeFileSync(STATE_FILE, JSON.stringify(state));
    } catch (err) {
      console.warn('[Logos] could not save:', err instanceof Error ? err.message : err);
    }
  }, 5000);
}

// ── Names ──────────────────────────────────────────────────────────────────

const NOISE = new Set(['fc', 'cf', 'sc', 'afc', 'ac', 'fk', 'cd', 'sd', 'ud', 'cp', 'club', 'de', 'the', 'sk', 'bk', 'if',
  'ssc', 'ca', 'cs', 'as', 'us', 'rc', 'sv', 'nk', 'hnk', 'ks', 'fbc', 'calcio', 'jk']);
const EXPAND: Record<string, string> = { dep: 'deportivo', atl: 'atletico', jrs: 'juniors', utd: 'united', st: 'saint' };
// Short names the feed uses for clubs TheSportsDB lists under their full name.
// Only a search hint: the result must still match this name and the country.
const SEARCH_AS: Record<string, string> = {
  olympiakos: 'Olympiacos', sparta: 'Sparta Prague', dusseldorf: 'Fortuna Dusseldorf', gyor: 'Gyori ETO',
  'puskas academy': 'Puskas Akademia', midtjylland: 'FC Midtjylland', 'f constanta': 'Farul Constanta',
  petrolul: 'Petrolul Ploiesti', legnica: 'Miedz Legnica', podbrezova: 'Zeleziarne Podbrezova', 'volos nfc': 'Volos',
  'ol nicosia': 'Olympiakos Nicosia', estrela: 'Estrela Amadora', 'san martin sj': 'San Martin San Juan',
  'sport recife pe': 'Sport Recife', copenhagen: 'FC Copenhagen',
};

const SIDE_MARKER = /\b(u-?\d{2}|women|womens|ladies|fem|femenino|feminino|w|ii|b|reserves?|youth|academy)\b/i;

/** "Hellas Verona F.C." → "hellas verona"; "Dep. Riestra" → "deportivo riestra". */
export function teamNameKey(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/\b([a-z])\.(?=[a-z]\.)/g, '$1').replace(/\./g, ' ')
    .split(/[^a-z0-9]+/).filter(Boolean)
    .map((w) => EXPAND[w] ?? w)
    .filter((w) => !NOISE.has(w))
    .join(' ');
}

// TheSportsDB's country names where ours differ.
const COUNTRY_ALIASES: Record<string, string> = { czechia: 'czech republic', 'united states': 'usa', 'south korea': 'korea republic' };
const sameCountry = (ours: string, theirs: string) => {
  const a = ours.toLowerCase();
  const b = (theirs || '').toLowerCase();
  return a === b || COUNTRY_ALIASES[a] === b;
};
// Leagues filed under a region rather than a country cannot be checked.
const checkable = (country: string) => Boolean(country) && !/^(international|world|europe|asia|africa|oceania|south america|north america|united states & canada)$/i.test(country);

// ── Checking crest addresses ──────────────────────────────────────────────

const probeQueue: string[] = [];
const probing = new Set<string>();

function health(url: string): 'ok' | 'bad' | 'unknown' {
  const known = state.urls[url];
  if (known && Date.now() - known.at < (known.ok ? OK_TTL_MS : BAD_TTL_MS)) return known.ok ? 'ok' : 'bad';
  if (!probing.has(url)) {
    probing.add(url);
    probeQueue.push(url);
    void pumpProbes();
  }
  return known ? (known.ok ? 'ok' : 'bad') : 'unknown';
}

let activeProbes = 0;
async function pumpProbes() {
  while (activeProbes < PROBE_CONCURRENCY && probeQueue.length) {
    const url = probeQueue.shift()!;
    activeProbes++;
    void probe(url).finally(() => {
      activeProbes--;
      probing.delete(url);
      void pumpProbes();
    });
  }
}

async function probe(url: string) {
  let ok = false;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GoalStream/1.0)' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const body = res.ok ? await res.arrayBuffer() : null;
    ok = Boolean(body && body.byteLength > 200 && /^image\//i.test(res.headers.get('content-type') ?? ''));
  } catch {
    // Unreachable counts as bad; it is tried again after BAD_TTL_MS.
  }
  state.urls[url] = { ok, at: Date.now() };
  save();
}

// ── Looking up missing crests ─────────────────────────────────────────────

const lookupQueue: { key: string; name: string; country: string }[] = [];
const queued = new Set<string>();
let lookingUp = false;

function foundFor(name: string, country: string): string | null | undefined {
  if (!checkable(country)) return undefined;
  const key = `${country.toLowerCase()}|${teamNameKey(name)}`;
  const known = state.found[key];
  if (known && Date.now() - known.at < (known.logo ? FOUND_TTL_MS : NOT_FOUND_TTL_MS)) return known.logo;
  if (!queued.has(key)) {
    queued.add(key);
    lookupQueue.push({ key, name, country });
    void pumpLookups();
  }
  return known?.logo;
}

async function pumpLookups() {
  if (lookingUp) return;
  lookingUp = true;
  try {
    while (lookupQueue.length) {
      const job = lookupQueue.shift()!;
      state.found[job.key] = { logo: await lookup(job.name, job.country), at: Date.now() };
      queued.delete(job.key);
      save();
      await new Promise((r) => setTimeout(r, LOOKUP_GAP_MS));
    }
  } finally {
    lookingUp = false;
  }
}

interface TsdbTeam { strTeam?: string; strTeamAlternate?: string; strTeamShort?: string; strCountry?: string; strSport?: string; strBadge?: string }

/**
 * TheSportsDB's crest for an exact name match in the same country, else null.
 * The free key returns only its best hit, so the search hint is tried, then
 * the club's own name, then the bare name ("Hellas Verona F.C." → "hellas verona").
 */
export async function lookup(name: string, country: string): Promise<string | null> {
  const key = teamNameKey(name);
  if (!key) return null;
  const hint = SEARCH_AS[key];
  const tries = [...new Set([hint, name.replace(/\./g, ' ').replace(/\s+/g, ' ').trim(), key].filter((t): t is string => Boolean(t)))];
  for (const [i, q] of tries.entries()) {
    if (i) await new Promise((r) => setTimeout(r, LOOKUP_GAP_MS));
    try {
      const res = await fetch(TSDB + encodeURIComponent(q), { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) continue;
      const teams: TsdbTeam[] = ((await res.json()) as { teams?: TsdbTeam[] | null }).teams ?? [];
      const logo = pickTeam(teams, hint ?? name, country);
      if (logo) return logo;
    } catch {
      // Try the next spelling.
    }
  }
  return null;
}

export function pickTeam(teams: TsdbTeam[], name: string, country: string): string | null {
  const want = teamNameKey(name);
  const sideOf = (n: string) => SIDE_MARKER.test(n);
  const hit = teams.find((t) =>
    t.strSport === 'Soccer' && t.strBadge && sameCountry(country, t.strCountry ?? '') &&
    sideOf(t.strTeam ?? '') === sideOf(name) &&
    [t.strTeam, ...(t.strTeamAlternate ?? '').split(','), t.strTeamShort].some((a) => a && teamNameKey(a) === want));
  return hit?.strBadge ? `${hit.strBadge}/small` : null;
}

// ── Applying it ────────────────────────────────────────────────────────────

const usable = (url: string) => !isPlaceholderLogo(url) && health(url) !== 'bad';

/**
 * The fixtures with every unusable crest replaced where a good one is known
 * (see the top of this file). Unchanged fixtures are returned as they are.
 */
export function fixTeamLogos(matches: Match[]): Match[] {
  const good = new Map<string, string>();
  for (const m of matches) {
    for (const side of [m.homeTeam, m.awayTeam]) {
      if (usable(side.logo)) good.set(teamNameKey(side.name), side.logo);
    }
  }
  const fix = <T extends { name: string; logo: string }>(side: T, country: string): T => {
    if (usable(side.logo)) return side;
    const logo = good.get(teamNameKey(side.name)) ?? foundFor(side.name, country) ?? '';
    return logo === side.logo ? side : { ...side, logo };
  };
  return matches.map((m) => {
    const homeTeam = fix(m.homeTeam, m.league.country);
    const awayTeam = fix(m.awayTeam, m.league.country);
    return homeTeam === m.homeTeam && awayTeam === m.awayTeam ? m : { ...m, homeTeam, awayTeam };
  });
}

/** A league's own logo if it is usable, else `fallback`. */
export function usableLeagueLogo(logo: string, fallback: string): string {
  return logo && usable(logo) ? logo : fallback;
}
