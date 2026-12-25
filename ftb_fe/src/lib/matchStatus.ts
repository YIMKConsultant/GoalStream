// Shared match-status helpers.
//
// The backend normalises every feed into LIVE / HT / UPCOMING / FINISHED, so the
// checks are simple — but they live here so no page hand-rolls its own and
// silently drops half-time fixtures from a "live" list.

import { Match } from '../types.js';

export const isLive = (match?: Match | null) => match?.status === 'LIVE' || match?.status === 'HT';
export const isUpcoming = (match?: Match | null) => match?.status === 'UPCOMING';
export const isFinished = (match?: Match | null) => match?.status === 'FINISHED';

/** Whether the match has a score to show (not before kickoff data arrives). */
export const hasScore = (match?: Match | null): boolean =>
  match?.homeScore != null && match?.awayScore != null;

/** "2 : 1", or "– : –" when there is no score. */
export function scoreText(match: Match, sep = ' : '): string {
  return hasScore(match) ? `${match.homeScore}${sep}${match.awayScore}` : `–${sep}–`;
}


export interface Badge {
  text: string;
  cls: string;
}

/** The little status pill: LIVE (with minute when known), HT, FT or UPCOMING. */
export function badge(match: Match): Badge {
  switch (match.status) {
    case 'LIVE':
      // Not pulsing: a fading pill drops below readable contrast mid-pulse (WCAG 1.4.3, 2.3.3).
      return { text: match.minute ? `${match.minute}'` : 'LIVE', cls: 'bg-red-600 text-white' };
    case 'HT':
      return { text: 'HT', cls: 'bg-amber-400 text-ink-950' };
    case 'FINISHED':
      return { text: 'FT', cls: 'bg-white/20 text-white' };
    default:
      // A shade darker than goal-blue: white 10px text needs 4.5:1 (4.9:1 here; goal-blue gives 4.0).
      return { text: 'UPCOMING', cls: 'bg-[#0B6FD8] text-white' };
  }
}

/** Local kickoff time, e.g. "19:30". */
export function kickoffTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Local kickoff date, e.g. "08 Aug". */
export function kickoffDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString([], { day: '2-digit', month: 'short' });
}

/** Full local date-time, e.g. "Wed, Sep 16, 19:30". */
export function formatDateTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** True when the kickoff falls on the viewer's own calendar day. */
export function isToday(iso?: string): boolean {
  if (!iso) return false;
  return sameDay(new Date(iso), new Date());
}

/** "Today", "Tomorrow", or "Thu 18 Sep" — for grouping a fixture list by day. */
export function dayLabel(iso?: string): string {
  if (!iso) return 'Date TBC';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Date TBC';
  const now = new Date();
  if (sameDay(d, now)) return 'Today';
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (sameDay(d, tomorrow)) return 'Tomorrow';
  return d.toLocaleDateString([], { weekday: 'short', day: '2-digit', month: 'short' });
}

/** A sortable key for the calendar day a kickoff falls on. */
export function dayKey(iso?: string): string {
  if (!iso) return '9999-99-99';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '9999-99-99';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "in 25 min" / "in 3 h 10 m" / "kicking off" — for standalone badges. */
export function timeUntil(iso?: string): string | null {
  if (!iso) return null;
  const mins = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  if (Number.isNaN(mins)) return null;
  if (mins <= 0) return 'kicking off';
  if (mins < 60) return `in ${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h >= 48) return `in ${Math.round(h / 24)} days`;
  return m ? `in ${h} h ${m} m` : `in ${h} h`;
}

/**
 * "Most popular first": live before not-live, then the server's popularity
 * (viewers right now, then the competition), then kickoff.
 */
export function byPopularity(a: Match, b: Match): number {
  return Number(isLive(b)) - Number(isLive(a))
    || (b.popularity ?? 0) - (a.popularity ?? 0)
    || new Date(a.startTime).getTime() - new Date(b.startTime).getTime();
}

export interface LeagueGroupInfo {
  league: Match['league'];
  /** The league's matches, most popular first. */
  matches: Match[];
}

/** Competitions of these matches, the one with the most popular match first. */
export function leaguesByPopularity(matches: Match[]): LeagueGroupInfo[] {
  const groups = new Map<string, LeagueGroupInfo>();
  for (const m of [...matches].sort(byPopularity)) {
    const g = groups.get(m.league.id) ?? groups.set(m.league.id, { league: m.league, matches: [] }).get(m.league.id)!;
    g.matches.push(m);
  }
  return [...groups.values()];
}

const byKickoff = (a: Match, b: Match) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime();

/** Group into `{ leagueName: Match[] }`, preserving first-seen order. */
export function groupByLeague(matches: Match[]): Record<string, Match[]> {
  const groups: Record<string, Match[]> = {};
  for (const m of matches) (groups[m.league.name] ??= []).push(m);
  return groups;
}

/** Group by calendar day, soonest day first, fixtures inside each day by kickoff. */
export function groupByDay(matches: Match[]): { key: string; label: string; matches: Match[] }[] {
  const groups = new Map<string, Match[]>();
  for (const m of [...matches].sort(byKickoff)) {
    const key = dayKey(m.startTime);
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(m);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, ms]) => ({ key, label: dayLabel(ms[0].startTime), matches: ms }));
}

export const sortByKickoff = (matches: Match[]) => [...matches].sort(byKickoff);
