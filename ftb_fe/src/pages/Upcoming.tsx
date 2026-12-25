import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, CalendarX, Search, Trophy, X } from 'lucide-react';
import { useData } from '../context/DataContext.js';
import LeagueSections from '../components/LeagueSections.js';
import { MatchListSkeleton } from '../components/Skeleton.js';
import LeagueBadge from '../components/LeagueBadge.js';
import { groupByDay, isUpcoming, kickoffTime, sortByKickoff } from '../lib/matchStatus.js';
import { usePageSeo } from '../lib/seo.js';

/**
 * Every scheduled fixture the feed is carrying, across every competition.
 *
 * Grouped by day, then by league inside each day, so "what's on tomorrow"
 * and "when does X play next" are both one glance. The competition chips
 * narrow it to one league; `?league=` lets other pages deep-link here.
 */
export default function Upcoming() {
  usePageSeo('/upcoming');
  const { matches, leagues, loading } = useData();
  const [params, setParams] = useSearchParams();
  const wantLeague = params.get('league') ?? 'all';
  const [q, setQ] = useState(params.get('q') ?? '');

  // Keep the URL in step with the search box so a filtered view can be shared.
  useEffect(() => {
    const next = new URLSearchParams(params);
    if (q.trim()) next.set('q', q.trim()); else next.delete('q');
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const setLeague = (id: string) => {
    const next = new URLSearchParams(params);
    if (id === 'all') next.delete('league'); else next.set('league', id);
    setParams(next, { replace: true });
  };

  const upcoming = useMemo(() => sortByKickoff(matches.filter(isUpcoming)), [matches]);

  // Chips: every league with at least one scheduled fixture, busiest first.
  const chips = useMemo(
    () => leagues.filter(l => l.upcomingMatches > 0).sort((a, b) => b.upcomingMatches - a.upcomingMatches || a.name.localeCompare(b.name)),
    [leagues],
  );

  const filtered = useMemo(() => {
    let list = upcoming;
    if (wantLeague !== 'all') list = list.filter(m => m.league.id === wantLeague || m.league.code.toLowerCase() === wantLeague.toLowerCase());
    if (q.trim()) {
      const needle = q.toLowerCase();
      list = list.filter(m =>
        (m.homeTeam.name + ' ' + m.awayTeam.name + ' ' + m.league.name + ' ' + m.league.country).toLowerCase().includes(needle)
      );
    }
    return list;
  }, [upcoming, wantLeague, q]);

  const days = useMemo(() => groupByDay(filtered), [filtered]);
  const selectedLeague = chips.find(l => l.id === wantLeague);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 mb-2">
        <h1 className="text-2xl sm:text-4xl font-extrabold flex items-center gap-3">
          <CalendarDays size={30} className="text-blue-400 shrink-0" />
          Upcoming <span className="wordmark-accent">fixtures</span>
        </h1>
        <div className="relative w-full sm:w-80 shrink-0">
          <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/55" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter by team, league or country…"
            aria-label="Filter upcoming fixtures"
            className="input pl-10 pr-9 bg-pitch-800"
          />
          {q && (
            <button onClick={() => setQ('')} aria-label="Clear" className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-white/60 hover:text-white">
              <X size={15} />
            </button>
          )}
        </div>
      </div>
      <p className="text-white/60 text-sm mb-5 max-w-3xl">
        {loading
          ? 'Loading the fixture list…'
          : `${upcoming.length} scheduled ${upcoming.length === 1 ? 'match' : 'matches'} across ${chips.length} competitions. Pick a competition, or scroll by day.`}
      </p>

      {/* Competition chips — scroll sideways on a phone instead of wrapping. */}
      {chips.length > 0 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-1 mb-6" role="tablist" aria-label="Competition">
          <button
            role="tab"
            aria-selected={wantLeague === 'all'}
            onClick={() => setLeague('all')}
            className={`shrink-0 flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold whitespace-nowrap transition-colors ${
              wantLeague === 'all'
                ? 'text-brand-300 bg-brand-400/15 ring-1 ring-brand-400/40'
                : 'text-white/60 bg-pitch-800 ring-1 ring-white/10 hover:text-white hover:ring-white/25'
            }`}
          >
            <Trophy size={14} /> All leagues
            <span className="text-[11px] tabular-nums">{upcoming.length}</span>
          </button>
          {chips.map((l) => {
            const active = wantLeague === l.id;
            return (
              <button
                key={l.id}
                role="tab"
                aria-selected={active}
                onClick={() => setLeague(active ? 'all' : l.id)}
                className={`shrink-0 flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'text-brand-300 bg-brand-400/15 ring-1 ring-brand-400/40'
                    : 'text-white/60 bg-pitch-800 ring-1 ring-white/10 hover:text-white hover:ring-white/25'
                }`}
                title={l.country}
              >
                <LeagueBadge logo={l.logo} country={l.country} size="sm" /> {l.name}
                <span className="text-[11px] tabular-nums">{l.upcomingMatches}</span>
              </button>
            );
          })}
        </div>
      )}

      {selectedLeague && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-brand-400/25 bg-brand-trail-soft px-4 py-3 text-sm">
          <LeagueBadge logo={selectedLeague.logo} country={selectedLeague.country} />
          <div className="min-w-0 flex-1">
            <p className="font-bold">{selectedLeague.name}</p>
            <p className="text-white/50 text-xs">
              {selectedLeague.country} · {selectedLeague.upcomingMatches} upcoming
              {selectedLeague.liveMatches > 0 && <> · <span className="text-red-400 font-bold">{selectedLeague.liveMatches} live</span></>}
            </p>
          </div>
          <Link to={`/league/${selectedLeague.id}`} className="btn-ghost text-sm px-3.5 py-1.5">League page</Link>
          <button onClick={() => setLeague('all')} className="btn-ghost text-sm px-3.5 py-1.5 flex items-center gap-1.5">
            <X size={14} /> Show all
          </button>
        </div>
      )}

      {loading ? (
        <MatchListSkeleton count={8} />
      ) : days.length === 0 ? (
        <div className="card p-10 text-center">
          <CalendarX size={32} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">
            {upcoming.length === 0 ? 'No upcoming fixtures right now' : 'Nothing matches that filter'}
          </p>
          <p className="text-sm text-white/55 mt-1.5 max-w-md mx-auto">
            {upcoming.length === 0
              ? 'New fixtures are pushed here as soon as they are scheduled.'
              : 'Try another competition, or clear the search.'}
          </p>
          {(wantLeague !== 'all' || q) && (
            <button onClick={() => { setLeague('all'); setQ(''); }} className="btn-primary text-sm mt-5">Show every league</button>
          )}
        </div>
      ) : (
        days.map((day) => (
          <div key={day.key} className="mb-8">
            <div className="flex items-baseline gap-3 mb-4 sticky top-14 lg:top-0 z-10 bg-pitch-900/95 backdrop-blur py-2 -my-2">
              <h2 className="text-xl font-bold">{day.label}</h2>
              <span className="text-xs text-white/60">
                {day.matches.length} {day.matches.length === 1 ? 'match' : 'matches'} · from {kickoffTime(day.matches[0].startTime)}
              </span>
            </div>
            <LeagueSections
              matches={day.matches}
              badgeFor={(ms) => (
                <span className="ml-auto text-xs text-white/60 shrink-0">
                  {ms.length} {ms.length === 1 ? 'match' : 'matches'}
                </span>
              )}
            />
          </div>
        ))
      )}
    </div>
  );
}
