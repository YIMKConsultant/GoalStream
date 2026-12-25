import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Search, ArrowRight, CalendarX, Radio, Trophy, CalendarDays, Play } from 'lucide-react';
import { useData } from '../context/DataContext.js';
import { Match } from '../types.js';
import LiveNow from '../components/LiveNow.js';
import AdSlot from '../components/AdSlot.js';
import MatchCard, { TeamCrest } from '../components/MatchCard.js';
import { MatchCardSkeleton, Skeleton, SkeletonGroup } from '../components/Skeleton.js';
import { badge, byPopularity, hasScore, isLive, isUpcoming, isFinished, kickoffTime, kickoffDate, scoreText, sortByKickoff, timeUntil } from '../lib/matchStatus.js';
import { usePageSeo } from '../lib/seo.js';

/** The hero: the biggest match on right now, or the next one to kick off. */
function HeroMatch({ match }: { match: Match }) {
  const live = isLive(match);
  const b = badge(match);
  return (
    <Link
      to={`/match/${match.id}`}
      className="relative block rounded-2xl overflow-hidden border border-brand-400/25 bg-pitch-800 mb-5
                 hover:border-brand-400/60 hover:shadow-brand transition-all group"
    >
      <div className="absolute inset-0 bg-brand-trail-soft opacity-70" aria-hidden="true" />
      <div className="absolute -right-24 -top-24 w-72 h-72 rounded-full bg-brand-400/10 blur-3xl" aria-hidden="true" />
      <div className="relative p-5 sm:p-8">
        <div className="flex flex-wrap items-center gap-2 mb-5 text-xs">
          <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${b.cls}`}>
            {live ? (match.status === 'HT' ? 'HALF TIME' : `LIVE · ${b.text}`) : `KICKS OFF ${(timeUntil(match.startTime) ?? '').toUpperCase()}`}
          </span>
          <span className="text-white/50">{match.league.name}</span>
        </div>

        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-6">
          <div className="flex flex-col sm:flex-row items-center gap-3 min-w-0">
            <TeamCrest team={match.homeTeam} className="w-14 h-14 sm:w-20 sm:h-20" />
            <span className="font-extrabold text-base sm:text-2xl text-center sm:text-left leading-tight">{match.homeTeam.name}</span>
          </div>
          <div className="text-center shrink-0">
            {live || isFinished(match) ? (
              <span className={`text-4xl sm:text-6xl font-black tabular-nums ${hasScore(match) ? '' : 'text-white/55'}`}>
                {hasScore(match) ? match.homeScore : '–'}<span className="text-white/50 px-1 sm:px-2">:</span>{hasScore(match) ? match.awayScore : '–'}
              </span>
            ) : (
              <>
                <span className="block text-3xl sm:text-5xl font-black tabular-nums">{kickoffTime(match.startTime)}</span>
                <span className="text-xs sm:text-sm text-white/50">{kickoffDate(match.startTime)}</span>
              </>
            )}
          </div>
          <div className="flex flex-col sm:flex-row-reverse items-center gap-3 min-w-0">
            <TeamCrest team={match.awayTeam} className="w-14 h-14 sm:w-20 sm:h-20" />
            <span className="font-extrabold text-base sm:text-2xl text-center sm:text-right leading-tight">{match.awayTeam.name}</span>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between gap-3">
          <p className="text-sm text-white/60 truncate">
            {match.venue && match.venue !== 'TBA' ? match.venue : live ? 'Streams are live for this fixture' : 'Streams appear around kickoff'}
          </p>
          <span className="btn-primary text-sm flex items-center gap-1.5 shrink-0 group-hover:brightness-110">
            <Play size={15} /> {live ? 'Watch now' : 'Open match'}
          </span>
        </div>
      </div>
    </Link>
  );
}

function RecentRow({ match }: { match: Match }) {
  const b = badge(match);
  const scored = !isUpcoming(match);
  return (
    <Link to={`/match/${match.id}`} className="flex items-center gap-3 p-2 rounded-lg hover:bg-white/5 transition-colors">
      <TeamCrest team={match.homeTeam} className="w-7 h-7" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium truncate">
          {match.homeTeam.name} <span className="text-white/55">v</span> {match.awayTeam.name}
        </p>
        <p className="text-xs text-white/60 truncate">{match.league.name}</p>
      </div>
      <div className="text-right shrink-0">
        <span className="text-sm font-bold tabular-nums">
          {scored ? scoreText(match, ':') : kickoffTime(match.startTime)}
        </span>
        <span className={`block text-[9px] font-bold px-1.5 rounded ${b.cls}`}>{b.text}</span>
      </div>
    </Link>
  );
}

export default function Dashboard() {
  usePageSeo('/');
  const { matches, leagues, loading } = useData();
  const navigate = useNavigate();
  const [q, setQ] = useState('');

  const live = useMemo(() => matches.filter(isLive).sort(byPopularity), [matches]);
  const upcoming = useMemo(() => sortByKickoff(matches.filter(isUpcoming)), [matches]);
  const finished = useMemo(() => matches.filter(isFinished), [matches]);

  const hero = live[0] ?? upcoming[0] ?? null;

  // Featured = the next two matches after the hero, live first.
  const featured = useMemo(
    () => [...live, ...upcoming].filter(m => m.id !== hero?.id).slice(0, 2),
    [live, upcoming, hero],
  );

  // Coming up across every competition — one per league so the rail shows breadth.
  const nextByLeague = useMemo(() => {
    const seen = new Set<string>();
    const out: Match[] = [];
    for (const m of upcoming) {
      if (seen.has(m.league.id)) continue;
      seen.add(m.league.id);
      out.push(m);
      if (out.length === 6) break;
    }
    return out;
  }, [upcoming]);

  // Recent rail = results first (most recent), then today's fixtures; search filters it.
  const recent = useMemo(() => {
    const all = [...finished, ...live, ...upcoming];
    if (!q.trim()) return all.slice(0, 8);
    const needle = q.toLowerCase();
    return all.filter((m) =>
      (m.homeTeam.name + ' ' + m.awayTeam.name + ' ' + m.league.name).toLowerCase().includes(needle)
    ).slice(0, 12);
  }, [finished, live, upcoming, q]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`);
  };

  const leaguesWithUpcoming = leagues.filter(l => l.upcomingMatches > 0).length;

  return (
    <div className="flex gap-6 p-4 sm:p-6 lg:p-8">
      <div className="flex-1 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 mb-6">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-extrabold truncate">Hello there!</h1>
            <p className="text-white/60 text-sm mt-1">
              {loading
                ? 'Fetching today’s fixtures…'
                : `${live.length} live · ${upcoming.length} upcoming across ${leaguesWithUpcoming} competitions`}
            </p>
          </div>
          <form onSubmit={submitSearch} className="sm:ml-auto relative w-full sm:w-[340px] lg:w-[400px] shrink-0">
            <Search size={19} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/55" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search teams, leagues…"
              aria-label="Search matches"
              className="w-full bg-pitch-800 border border-white/10 rounded-xl pl-11 pr-4 py-3
                         text-base placeholder-white/30 focus:outline-none focus:border-brand-400/50
                         focus:ring-1 focus:ring-brand-400/25 transition-colors"
            />
          </form>
        </div>

        {/* Hero */}
        {loading ? (
          <SkeletonGroup label="Loading the featured match">
            <Skeleton className="h-64 w-full rounded-2xl mb-5" />
          </SkeletonGroup>
        ) : hero ? (
          <HeroMatch match={hero} />
        ) : (
          <div className="card p-8 text-center mb-5">
            <CalendarX size={30} className="mx-auto text-white/15 mb-3" />
            <p className="font-bold text-white/70">No matches to feature right now</p>
            <p className="text-sm text-white/55 mt-1.5 max-w-md mx-auto">Nothing is scheduled. Browse a league or check back later.</p>
            <div className="flex flex-wrap gap-2.5 justify-center mt-5">
              <Link to="/leagues" className="btn-primary text-sm">Browse leagues</Link>
            </div>
          </div>
        )}

        <AdSlot placement="home_top" className="mb-6" />

        {/* Live now — in-play matches, playable inline */}
        <LiveNow matches={live} />

        {/* Coming up across all leagues */}
        {(loading || nextByLeague.length > 0) && (
          <section className="mb-8">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <CalendarDays size={18} className="text-blue-400 shrink-0" />
              <h2 className="text-lg font-bold">Coming up</h2>
              {!loading && (
                <span className="text-xs bg-blue-600/20 text-blue-300 px-2 py-0.5 rounded-full">
                  {upcoming.length} fixtures
                </span>
              )}
              <Link to="/upcoming" className="ml-auto text-sm text-brand-300 hover:underline flex items-center gap-1 shrink-0">
                All upcoming <ArrowRight size={14} />
              </Link>
            </div>
            <p className="text-white/60 text-sm mb-3">The next kickoff in each competition — every league is on the Upcoming page.</p>
            {loading ? (
              <SkeletonGroup label="Loading upcoming matches">
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {Array.from({ length: 3 }).map((_, i) => <MatchCardSkeleton key={i} />)}
                </div>
              </SkeletonGroup>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {nextByLeague.map((m) => <MatchCard key={m.id} match={m} />)}
              </div>
            )}
          </section>
        )}

        <AdSlot placement="home_mid" className="mb-8" />

        {/* Featured */}
        <h2 className="text-lg font-bold mb-3">Featured matches</h2>
        {loading ? (
          <SkeletonGroup label="Loading featured matches">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <MatchCardSkeleton />
              <MatchCardSkeleton />
            </div>
          </SkeletonGroup>
        ) : featured.length === 0 ? (
          <div className="card p-8 text-center">
            <Radio size={30} className="mx-auto text-white/15 mb-3" />
            <p className="font-bold text-white/70">Nothing else to feature</p>
            <p className="text-sm text-white/55 mt-1.5">The fixture list is thin right now — try a league.</p>
            <div className="flex flex-wrap gap-2.5 justify-center mt-5">
              <Link to="/leagues" className="btn-ghost text-sm flex items-center gap-1.5"><Trophy size={14} /> Leagues</Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {featured.map((m) => <MatchCard key={m.id} match={m} />)}
          </div>
        )}
      </div>

      {/* Right rail — Recent matches. Hidden below 2xl so it never squeezes the main column. */}
      <aside className="hidden 2xl:block w-80 shrink-0">
        <div className="sticky top-6 space-y-5">
          <div className="card p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-bold">Recent matches</h2>
              <Link to="/live" className="text-white/60 hover:text-brand-300" aria-label="Go to Live">
                <ArrowRight size={18} />
              </Link>
            </div>
            {loading ? (
              <SkeletonGroup label="Loading recent matches">
                <div className="space-y-3">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="flex items-center gap-3">
                      <Skeleton className="h-7 w-7 rounded-full shrink-0" />
                      <div className="flex-1 space-y-1.5">
                        <Skeleton className="h-3.5 w-full" />
                        <Skeleton className="h-2.5 w-1/2" />
                      </div>
                    </div>
                  ))}
                </div>
              </SkeletonGroup>
            ) : recent.length === 0 ? (
              <p className="text-white/55 text-sm">{q.trim() ? 'Nothing matches that search.' : 'No matches today.'}</p>
            ) : (
              <div className="flex flex-col gap-1">
                {recent.map((m) => <RecentRow key={m.id} match={m} />)}
              </div>
            )}
          </div>
          <AdSlot placement="sidebar" />
        </div>
      </aside>
    </div>
  );
}
