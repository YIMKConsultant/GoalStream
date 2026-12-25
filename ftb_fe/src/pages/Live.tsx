import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Radio, Clock, CalendarDays, Trophy, TvMinimalPlay, Search, SearchX, X } from 'lucide-react';
import { useData } from '../context/DataContext.js';
import LiveNow from '../components/LiveNow.js';
import LeagueSections from '../components/LeagueSections.js';
import { MatchListSkeleton } from '../components/Skeleton.js';
import LeagueBadge from '../components/LeagueBadge.js';
import { badge, byPopularity, hasScore, isLive, isUpcoming, isToday, kickoffTime, leaguesByPopularity, sortByKickoff, type LeagueGroupInfo } from '../lib/matchStatus.js';
import type { Match } from '../types.js';
import { usePageSeo } from '../lib/seo.js';

/**
 * Live Now. First the viewer picks a competition — every league with a match
 * in play, the most popular first — then sees all of that league's live
 * matches (/live?league=<id>), most popular first, playable inline.
 */

/** A league search matches the competition's name, country or code. */
const inLeague = (m: Match, needle: string) =>
  !needle || `${m.league.name} ${m.league.country ?? ''} ${m.league.code ?? ''}`.toLowerCase().includes(needle);

// Accent pill button, matching the left-pane style.
const pillBtn = 'flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold whitespace-nowrap ' +
  'text-brand-300 bg-brand-400/15 ring-1 ring-brand-400/40 hover:bg-brand-400/25 transition-colors';

/** One competition on the picker: badge, name, live count and its top match. */
function LeagueChoice({ group, onPick }: { group: LeagueGroupInfo; onPick: () => void }) {
  const top = group.matches[0];
  const b = badge(top);
  return (
    <button onClick={onPick} className="card group w-full text-left p-4 flex items-center gap-3 hover:bg-pitch-700/60">
      <LeagueBadge logo={group.league.logo} country={group.league.country} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="font-bold truncate group-hover:text-brand-300 transition-colors">{group.league.name}</span>
          <span className="shrink-0 text-[11px] font-bold text-red-400 bg-red-500/15 px-1.5 py-0.5 rounded-full">
            {group.matches.length} live
          </span>
        </span>
        <span className="block text-xs text-white/60 truncate mt-0.5">{group.league.country}</span>
        <span className="flex items-center gap-1.5 text-xs text-white/60 mt-1.5 min-w-0">
          <span className={`px-1.5 rounded text-[10px] font-bold shrink-0 ${b.cls}`}>{b.text}</span>
          <span className="truncate">
            {top.homeTeam.name} <span className="font-bold tabular-nums text-white/80">{hasScore(top) ? `${top.homeScore}–${top.awayScore}` : 'vs'}</span> {top.awayTeam.name}
          </span>
          {group.matches.length > 1 && <span className="text-white/55 shrink-0">+{group.matches.length - 1}</span>}
        </span>
      </span>
      <ChevronRight size={18} className="text-white/55 group-hover:text-brand-300 shrink-0" />
    </button>
  );
}

export default function Live() {
  usePageSeo('/live');
  const { matches, loading } = useData();
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const [params, setParams] = useSearchParams();
  const leagueId = params.get('league');
  const pickLeague = (id: string | null) => {
    setParams(id ? { league: id } : {});
    window.scrollTo({ top: 0 });
  };

  const allLive = useMemo(() => matches.filter(isLive), [matches]);
  const liveLeagues = useMemo(() => leaguesByPopularity(allLive), [allLive]);
  const chosen = leagueId ? liveLeagues.find((g) => g.league.id === leagueId) ?? null : null;
  const chosenName = chosen?.league.name ?? matches.find((m) => m.league.id === leagueId)?.league.name ?? 'This league';
  // Kicking off later today, soonest first.
  const allToday = useMemo(
    () => sortByKickoff(matches.filter(m => isUpcoming(m) && isToday(m.startTime))),
    [matches],
  );
  const leagues = useMemo(() => liveLeagues.filter((g) => inLeague(g.matches[0], needle)), [liveLeagues, needle]);
  const today = useMemo(() => allToday.filter((m) => inLeague(m, needle)), [allToday, needle]);

  const nothingOn = !loading && allLive.length === 0 && allToday.length === 0;
  const noMatch = !loading && !nothingOn && leagues.length === 0 && today.length === 0;

  // Step 2: one league's live matches.
  if (leagueId) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <button onClick={() => pickLeague(null)} className="inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white mb-4">
          <ArrowLeft size={15} /> All live leagues
        </button>
        <div className="flex items-center gap-3 mb-6">
          {chosen && <LeagueBadge logo={chosen.league.logo} country={chosen.league.country} />}
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-extrabold truncate">{chosenName}</h1>
            {chosen?.league.country && <p className="text-sm text-white/60">{chosen.league.country}</p>}
          </div>
          {chosen && (
            <Link to={`/league/${chosen.league.id}`} className="ml-auto btn-ghost text-sm px-3 py-1.5 shrink-0 flex items-center gap-1">
              <Trophy size={14} /> League page
            </Link>
          )}
        </div>
        {loading && <MatchListSkeleton count={4} />}
        {!loading && chosen && <LiveNow matches={[...chosen.matches].sort(byPopularity)} title="Live matches" linkToLive={false} />}
        {!loading && !chosen && (
          <div className="card p-8 text-center">
            <TvMinimalPlay size={30} className="mx-auto text-white/15 mb-3" />
            <p className="font-bold text-white/70">No live matches in {chosenName} right now</p>
            <p className="text-sm text-white/55 mt-1.5">Its matches may have just finished. Pick another league that is live.</p>
            <button onClick={() => pickLeague(null)} className="btn-primary text-sm mt-5">Choose a league</button>
          </div>
        )}
        {!loading && chosen && (
          <p className="text-white/50 text-[11px] mt-3 flex items-center gap-1.5">
            <Radio size={12} /> Scores and minutes are pushed as they change.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 mb-6">
        <h1 className="text-2xl sm:text-4xl font-extrabold">
          Live <span className="wordmark-accent">Now</span>
        </h1>
        {/* Scrolls sideways on a phone instead of wrapping into rows. */}
        <div className="flex gap-2 shrink-0 overflow-x-auto no-scrollbar -mx-1 px-1">
          <Link to="/upcoming" className={pillBtn}><CalendarDays size={15} /> Upcoming</Link>
          <Link to="/leagues" className={pillBtn}><Trophy size={15} /> Leagues</Link>
        </div>
      </div>

      {/* League search — only when there is something to search. */}
      {!nothingOn && (
        <div className="relative w-full sm:max-w-md mb-6">
          <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/55" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search leagues…"
            aria-label="Search leagues"
            className="input pl-10 pr-9 bg-pitch-800"
          />
          {q && (
            <button onClick={() => setQ('')} aria-label="Clear" className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-white/60 hover:text-white">
              <X size={15} />
            </button>
          )}
        </div>
      )}

      {loading && <MatchListSkeleton count={5} />}

      {noMatch && (
        <div className="card p-8 text-center mb-8">
          <SearchX size={30} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">No league matches “{q.trim()}”</p>
          <p className="text-sm text-white/55 mt-1.5">Nothing live or on today in a league with that name or country.</p>
          <button onClick={() => setQ('')} className="btn-primary text-sm mt-5">Show every league</button>
        </div>
      )}

      {/* Step 1: choose a league with live matches, most popular first. */}
      {!loading && leagues.length > 0 && (
        <section className="mb-8">
          <div className="flex items-center gap-2 mb-1">
            <Radio size={18} className="text-red-400 animate-pulse shrink-0" />
            <h2 className="text-lg font-bold">Choose a league</h2>
            <span className="text-xs bg-red-600/20 text-red-400 px-2 py-0.5 rounded-full">
              {allLive.length} live {allLive.length === 1 ? 'match' : 'matches'}
            </span>
          </div>
          <p className="text-white/60 text-sm mb-3">Most popular first — pick one to see all its live matches.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {leagues.map((g) => <LeagueChoice key={g.league.id} group={g} onPick={() => pickLeague(g.league.id)} />)}
          </div>
        </section>
      )}

      {/* Kicking off later today */}
      {!loading && today.length > 0 && (
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-1">
            <Clock size={20} className="text-blue-400" />
            <h2 className="text-xl font-bold">On today</h2>
            <span className="text-xs bg-blue-600/20 text-blue-300 px-2 py-0.5 rounded-full">
              {today.length} {today.length === 1 ? 'match' : 'matches'}
            </span>
          </div>
          <p className="text-white/60 text-sm mb-4">Kicking off later — open one and the stream appears around kickoff.</p>
          <LeagueSections
            matches={today}
            badgeFor={(ms) => <span className="text-xs text-white/60">from {kickoffTime(ms[0].startTime)}</span>}
          />
        </div>
      )}

      {nothingOn && (
        <div className="card p-8 text-center">
          <TvMinimalPlay size={30} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">Nothing is live right now</p>
          <p className="text-sm text-white/55 mt-1.5 max-w-md mx-auto">
            No match is in play or scheduled for today. Every later fixture, in every league, is on the Upcoming page.
          </p>
          <div className="flex flex-wrap gap-2.5 justify-center mt-5">
            <Link to="/upcoming" className="btn-primary text-sm flex items-center gap-1.5"><CalendarDays size={14} /> Upcoming fixtures</Link>
            <Link to="/leagues" className="btn-ghost text-sm">Browse leagues</Link>
          </div>
        </div>
      )}

      {!loading && (leagues.length > 0 || today.length > 0) && (
        <p className="text-white/50 text-[11px] mt-3 flex items-center gap-1.5">
          <Radio size={12} /> Scores and minutes are pushed as they change.
        </p>
      )}
    </div>
  );
}
