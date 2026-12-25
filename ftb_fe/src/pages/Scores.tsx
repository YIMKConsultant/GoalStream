import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Search, SearchX, X, CalendarX2 } from 'lucide-react';
import { useData } from '../context/DataContext.js';
import { MatchListSkeleton } from '../components/Skeleton.js';
import { TeamCrest, FavoriteButton } from '../components/MatchCard.js';
import LeagueBadge from '../components/LeagueBadge.js';
import { byPopularity, dayKey, dayLabel, groupByLeague, hasScore, isFinished, isLive, isUpcoming, kickoffTime, sortByKickoff } from '../lib/matchStatus.js';
import type { Match } from '../types.js';
import { usePageSeo } from '../lib/seo.js';

/**
 * Live scores — every fixture of one day as a compact scoreboard, split by
 * competition. The feed is pushed over the socket, so scores and minutes move
 * on their own while the page is open. Watching lives on /live; this page is
 * for following results at a glance.
 */

type Filter = 'all' | 'live' | 'finished' | 'upcoming';

const FILTERS: { id: Filter; label: string; test: (m: Match) => boolean }[] = [
  { id: 'all',      label: 'All',      test: () => true },
  { id: 'live',     label: 'Live',     test: isLive },
  { id: 'finished', label: 'Finished', test: isFinished },
  { id: 'upcoming', label: 'Upcoming', test: isUpcoming },
];

const inSearch = (m: Match, needle: string) =>
  !needle || `${m.homeTeam.name} ${m.awayTeam.name} ${m.league.name} ${m.league.country ?? ''}`.toLowerCase().includes(needle);

const chip = (on: boolean) =>
  'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors ' +
  (on ? 'text-brand-300 bg-brand-400/15 ring-1 ring-brand-400/40' : 'text-white/55 hover:text-white bg-white/[0.04] ring-1 ring-white/10');

/** Left column: the minute, HT, FT, or the kickoff time. */
function StatusCell({ match }: { match: Match }) {
  if (match.status === 'LIVE') {
    return <span className="text-red-400 font-bold tabular-nums">{match.minute ? `${match.minute}'` : 'LIVE'}</span>;
  }
  if (match.status === 'HT') return <span className="text-amber-300 font-bold">HT</span>;
  if (match.status === 'FINISHED') return <span className="text-white/60 font-semibold">FT</span>;
  return <span className="text-white/60 tabular-nums">{kickoffTime(match.startTime)}</span>;
}

function ScoreRow({ match }: { match: Match }) {
  const live = isLive(match);
  const started = live || isFinished(match);
  const scored = hasScore(match);
  const homeWon = scored && isFinished(match) && match.homeScore > match.awayScore;
  const awayWon = scored && isFinished(match) && match.awayScore > match.homeScore;

  return (
    <div className={`flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2.5 border-t border-white/5 first:border-t-0 ${live ? 'bg-red-500/[0.06]' : ''}`}>
      <span className="w-[4.25rem] shrink-0 text-xs text-center whitespace-nowrap">
        {live && <span className="live-dot !w-1.5 !h-1.5 !mr-0.5 align-middle" />}
        <StatusCell match={match} />
      </span>
      <Link to={`/match/${match.id}`} className="flex-1 min-w-0 grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3 group">
        <span className={`flex items-center justify-end gap-2 min-w-0 text-sm ${homeWon ? 'font-bold text-white' : 'text-white/80'}`}>
          <span className="truncate text-right group-hover:text-brand-300 transition-colors">{match.homeTeam.name}</span>
          <TeamCrest team={match.homeTeam} className="w-5 h-5 shrink-0" />
        </span>
        <span className={`min-w-[3.5rem] text-center rounded-md px-2 py-0.5 tabular-nums font-black ${
          live ? 'bg-red-500/15 text-white' : started ? 'bg-white/[0.06] text-white' : 'text-white/55 font-semibold'
        }`}>
          {started && scored ? <>{match.homeScore}<span className="text-white/55"> - </span>{match.awayScore}</> : started ? <span className="text-white/55" title="Live score unavailable">– - –</span> : 'vs'}
        </span>
        <span className={`flex items-center gap-2 min-w-0 text-sm ${awayWon ? 'font-bold text-white' : 'text-white/80'}`}>
          <TeamCrest team={match.awayTeam} className="w-5 h-5 shrink-0" />
          <span className="truncate group-hover:text-brand-300 transition-colors">{match.awayTeam.name}</span>
        </span>
      </Link>
      <FavoriteButton matchId={match.id} size={14} className="shrink-0" />
    </div>
  );
}

export default function Scores() {
  usePageSeo('/scores');
  const { matches, loading } = useData();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();


  // Every day the feed covers, in order — the feed is a rolling window, so
  // this is usually yesterday's results through the next few days.
  const days = useMemo(() => {
    const seen = new Map<string, string>();
    for (const m of sortByKickoff(matches)) if (!seen.has(dayKey(m.startTime))) seen.set(dayKey(m.startTime), dayLabel(m.startTime));
    return [...seen.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, label]) => ({ key, label }));
  }, [matches]);

  const todayKey = dayKey(new Date().toISOString());
  const yesterdayKey = dayKey(new Date(Date.now() - 864e5).toISOString());
  const [day, setDay] = useState<string | null>(null);
  // Today when it has fixtures, else the nearest day that does.
  const selected = day && days.some((d) => d.key === day)
    ? day
    : days.find((d) => d.key === todayKey)?.key ?? days.find((d) => d.key > todayKey)?.key ?? days[days.length - 1]?.key ?? null;

  const ofDay = useMemo(() => sortByKickoff(matches.filter((m) => dayKey(m.startTime) === selected)), [matches, selected]);
  const searched = useMemo(() => ofDay.filter((m) => inSearch(m, needle)), [ofDay, needle]);
  const test = FILTERS.find((f) => f.id === filter)!.test;
  // Most popular first: live matches, then the busiest / biggest competitions;
  // leagues keep the order of their most popular match.
  const shown = useMemo(
    () => [...searched.filter(test)].sort(byPopularity),
    [searched, test],
  );
  const groups = groupByLeague(shown);
  const liveTotal = matches.filter(isLive).length;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-5">
        <div>
          <h1 className="text-2xl sm:text-4xl font-extrabold">
            Live <span className="wordmark-accent">Scores</span>
          </h1>
          <p className="text-sm text-white/60 mt-1">Results and live scores, updated as they change.</p>
        </div>
        {liveTotal > 0 && (
          <Link to="/live" className="text-sm text-brand-300 hover:underline flex items-center gap-1 shrink-0">
            <span className="live-dot" /> {liveTotal} in play — watch <ChevronRight size={14} />
          </Link>
        )}
      </div>

      {/* Day tabs scroll sideways on a phone. */}
      {days.length > 0 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 mb-3" role="tablist" aria-label="Day">
          {days.map((d) => (
            <button key={d.key} role="tab" aria-selected={d.key === selected} onClick={() => setDay(d.key)} className={chip(d.key === selected)}>
              {d.key === yesterdayKey ? 'Yesterday' : d.label}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center mb-6">
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1">
          {FILTERS.map((f) => {
            const n = ofDay.filter((m) => inSearch(m, needle) && f.test(m)).length;
            return (
              <button key={f.id} onClick={() => setFilter(f.id)} aria-pressed={filter === f.id} className={chip(filter === f.id)}>
                {f.id === 'live' && n > 0 && <span className="live-dot !mr-0" />}
                {f.label}
                <span className="text-[11px] tabular-nums opacity-60">{n}</span>
              </button>
            );
          })}
        </div>
        <div className="relative sm:ml-auto sm:w-64">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/55" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Team or league…"
            aria-label="Search teams or leagues"
            className="input pl-9 pr-8 py-2 bg-pitch-800 text-sm"
          />
          {q && (
            <button onClick={() => setQ('')} aria-label="Clear" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-white/60 hover:text-white">
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {loading && <MatchListSkeleton count={6} />}

      {!loading && days.length === 0 && (
        <div className="card p-10 text-center">
          <CalendarX2 size={30} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">No fixtures right now</p>
          <p className="text-sm text-white/55 mt-1.5">Scores appear here as soon as matches are scheduled.</p>
        </div>
      )}

      {!loading && days.length > 0 && shown.length === 0 && (
        <div className="card p-8 text-center">
          <SearchX size={28} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">
            {needle ? `Nothing matches “${q.trim()}”` : `No ${filter === 'all' ? '' : FILTERS.find((f) => f.id === filter)!.label.toLowerCase() + ' '}matches on this day`}
          </p>
          <button onClick={() => { setQ(''); setFilter('all'); }} className="btn-ghost text-sm mt-4 px-4 py-1.5">Show all</button>
        </div>
      )}

      {!loading && Object.entries(groups).map(([name, ms]) => (
        <section key={name} className="card mb-4 overflow-hidden hover:border-white/5">
          <Link to={`/league/${ms[0].league.id}`} className="group flex items-center gap-2 px-3 sm:px-4 py-2.5 bg-white/[0.03] border-b border-white/5">
            <LeagueBadge logo={ms[0].league.logo} country={ms[0].league.country} size="sm" />
            <h2 className="font-bold text-sm truncate group-hover:text-brand-300 transition-colors">{name}</h2>
            {ms[0].league.country && <span className="text-xs text-white/55 hidden sm:inline truncate">{ms[0].league.country}</span>}
            {ms.some(isLive) && <span className="ml-auto text-[11px] font-bold text-red-400 shrink-0">{ms.filter(isLive).length} live</span>}
            <ChevronRight size={15} className={`text-white/55 group-hover:text-brand-300 shrink-0 ${ms.some(isLive) ? '' : 'ml-auto'}`} />
          </Link>
          {ms.map((m) => <ScoreRow key={m.id} match={m} />)}
        </section>
      ))}
    </div>
  );
}
