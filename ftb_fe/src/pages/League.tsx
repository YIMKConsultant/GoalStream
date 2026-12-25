import React, { useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { CalendarX, CalendarDays, ArrowLeft } from 'lucide-react';
import { useData } from '../context/DataContext.js';
import MatchCard from '../components/MatchCard.js';
import { MatchGridSkeleton } from '../components/Skeleton.js';
import LeagueBadge from '../components/LeagueBadge.js';
import { isLive, isUpcoming, isFinished, sortByKickoff } from '../lib/matchStatus.js';
import { SITE_URL, leagueDescription, useSeo } from '../lib/seo.js';

type Tab = 'all' | 'upcoming' | 'results';

export default function League() {
  const { id = '' } = useParams();
  const { matches, leagues, loading } = useData();
  const [tab, setTab] = useState<Tab>('all');

  const meta = useMemo(
    () => leagues.find(l => l.id === id || l.code.toLowerCase() === id.toLowerCase()) ?? null,
    [leagues, id],
  );

  const leagueMatches = useMemo(
    () => matches.filter(m => m.league.id === id || (meta ? m.league.id === meta.id : false)),
    [matches, id, meta],
  );

  const live = leagueMatches.filter(isLive);
  const upcoming = sortByKickoff(leagueMatches.filter(isUpcoming));
  const finished = leagueMatches.filter(isFinished)
    .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());

  useSeo(loading ? null : meta ? {
    title: `${meta.name} Fixtures, Results & Live Scores — GoalStream`,
    // The same words scripts/prerender.mjs writes into the page's HTML.
    description: leagueDescription(meta),
    path: `/league/${meta.id}`,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Leagues', item: `${SITE_URL}/leagues` },
        { '@type': 'ListItem', position: 2, name: meta.name, item: `${SITE_URL}/league/${meta.id}` },
      ],
    },
  } : {
    title: 'Competition not found — GoalStream',
    description: 'This competition is not in the GoalStream feed right now.',
    noindex: true,
  });

  const grid = 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4 sm:gap-5';
  const tabs: { id: Tab; label: string; n: number }[] = [
    { id: 'all', label: 'All', n: leagueMatches.length },
    { id: 'upcoming', label: 'Upcoming', n: upcoming.length },
    { id: 'results', label: 'Results', n: finished.length },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <Link to="/leagues" className="inline-flex items-center gap-1 text-sm text-white/60 hover:text-brand-300 mb-3">
        <ArrowLeft size={14} /> All leagues
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-6">
        <div className="min-w-0 flex items-center gap-3">
          {meta && <LeagueBadge logo={meta.logo} country={meta.country} size="lg" />}
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold mb-1">{meta?.name ?? id}</h1>
            <p className="text-white/60 text-sm">
              {meta ? `${meta.country} · ` : ''}
              {live.length > 0 && <span className="text-red-400 font-bold">{live.length} live · </span>}
              {upcoming.length} upcoming · {finished.length} results
            </p>
          </div>
        </div>
        {upcoming.length > 0 && (
          <Link to={`/upcoming?league=${meta?.id ?? id}`} className="btn-primary flex items-center gap-1.5 text-sm shrink-0">
            <CalendarDays size={15} /> Schedule
          </Link>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-2 mb-6 border-b border-white/10 pb-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-colors ${
              tab === t.id
                ? 'bg-brand-400/15 text-brand-300 ring-1 ring-brand-400/40'
                : 'text-white/50 hover:text-white hover:bg-white/5'
            }`}
          >
            {t.label} <span className="text-xs opacity-60 tabular-nums">{t.n}</span>
          </button>
        ))}
      </div>

      {loading && <MatchGridSkeleton count={6} />}

      {!loading && leagueMatches.length === 0 && (
        <div className="card p-10 text-center">
          <CalendarX size={32} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">No matches for this competition</p>
          <p className="text-sm text-white/55 mt-1.5 max-w-md mx-auto">
            Nothing is in the feed for it right now. Competitions appear as soon as a fixture is scheduled.
          </p>
          <Link to="/upcoming" className="btn-primary text-sm mt-5 inline-block">All upcoming fixtures</Link>
        </div>
      )}

      {!loading && leagueMatches.length > 0 && (
        <div className="space-y-8">
          {tab !== 'results' && live.length > 0 && (
            <section>
              <h2 className="text-lg font-bold mb-3 flex items-center gap-2"><span className="live-dot" /> Live</h2>
              <div className={grid}>{live.map((m) => <MatchCard key={m.id} match={m} />)}</div>
            </section>
          )}
          {tab !== 'results' && upcoming.length > 0 && (
            <section>
              <h2 className="text-lg font-bold mb-3 text-blue-400">Upcoming games</h2>
              <div className={grid}>{upcoming.map((m) => <MatchCard key={m.id} match={m} />)}</div>
            </section>
          )}
          {tab !== 'upcoming' && finished.length > 0 && (
            <section>
              <h2 className="text-lg font-bold mb-3 text-white/80">Results</h2>
              <div className={grid}>{finished.map((m) => <MatchCard key={m.id} match={m} />)}</div>
            </section>
          )}
          {tab === 'upcoming' && upcoming.length === 0 && live.length === 0 && (
            <p className="text-white/60 text-sm">No upcoming fixtures for this competition right now.</p>
          )}
          {tab === 'results' && finished.length === 0 && (
            <p className="text-white/60 text-sm">No results for this competition yet.</p>
          )}
        </div>
      )}
    </div>
  );
}
