import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trophy, CalendarDays, Search, Radio } from 'lucide-react';
import { useData } from '../context/DataContext.js';
import { LeagueGridSkeleton } from '../components/Skeleton.js';
import LeagueBadge from '../components/LeagueBadge.js';
import type { League } from '../types.js';
import { usePageSeo } from '../lib/seo.js';

/**
 * Every competition GoalStream follows, grouped by confederation and then by
 * club / national-team / domestic, in the catalog's order (see
 * ftb_be/server/leagueCatalog.ts). Competitions with no fixture right now
 * are still listed, dimmed. Anything else the feed carries sits under
 * "Other competitions", busiest first.
 */
const REGIONS: { id: NonNullable<League['region']>; label: string; icon: string }[] = [
  { id: 'UEFA', label: 'UEFA — Europe', icon: '🇪🇺' },
  { id: 'CONMEBOL', label: 'CONMEBOL — South America', icon: '🌎' },
  { id: 'CONCACAF', label: 'CONCACAF — North & Central America, Caribbean', icon: '🌎' },
  { id: 'AFC', label: 'AFC — Asia', icon: '🌏' },
  { id: 'CAF', label: 'CAF — Africa', icon: '🌍' },
  { id: 'OFC', label: 'OFC — Oceania', icon: '🌊' },
  { id: 'FIFA', label: 'FIFA — Worldwide', icon: '🌐' },
];
const GROUPS: NonNullable<League['group']>[] = ['Club competitions', 'National teams', 'Domestic leagues'];

function LeagueCard({ l }: { l: League }) {
  const empty = l.totalMatches === 0;
  // An empty competition dims its badge only — fading the whole card took its text below readable contrast.
  return (
    <div className={`card p-4 sm:p-5 flex items-center gap-3 sm:gap-4 ${empty ? '[&_img]:opacity-50' : ''}`}>
      <Link to={`/league/${l.id}`} className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1 group">
        <LeagueBadge logo={l.logo} country={l.country} />
        <div className="min-w-0">
          <p className="font-bold leading-tight line-clamp-2 group-hover:text-brand-300 transition-colors">{l.name}</p>
          <p className="text-xs text-white/60 mt-0.5 flex flex-wrap items-center gap-x-1.5">
            <span>{l.country}</span>
            {l.liveMatches > 0 && (
              <span className="text-red-400 font-bold flex items-center gap-1">
                · <Radio size={10} className="animate-pulse" /> {l.liveMatches} live
              </span>
            )}
            {l.upcomingMatches > 0 && <span>· {l.upcomingMatches} upcoming</span>}
            {empty && <span>· No fixtures right now</span>}
          </p>
        </div>
      </Link>

      {/* Straight to that league's schedule. */}
      {!empty && (
        <Link
          to={l.upcomingMatches > 0 ? `/upcoming?league=${l.id}` : `/league/${l.id}`}
          className="shrink-0 flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg
                     bg-brand-400 text-ink-950 hover:bg-brand-300 transition-colors"
          title={l.upcomingMatches > 0 ? 'Upcoming fixtures' : 'League page'}
        >
          <CalendarDays size={13} /> {l.upcomingMatches > 0 ? 'Fixtures' : 'Open'}
        </Link>
      )}
    </div>
  );
}

const grid = 'grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-4';

export default function Leagues() {
  usePageSeo('/leagues');
  const { leagues, loading, failed } = useData();
  const [q, setQ] = useState('');
  const [activeOnly, setActiveOnly] = useState(false);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return leagues.filter(l =>
      (!activeOnly || l.totalMatches > 0) &&
      (!needle || (l.name + ' ' + l.country + ' ' + l.code + ' ' + (l.region ?? '')).toLowerCase().includes(needle)));
  }, [leagues, q, activeOnly]);

  const sections = useMemo(() => {
    const byOrder = (a: League, b: League) => (a.order ?? 0) - (b.order ?? 0);
    const regions = REGIONS.map(r => ({
      ...r,
      groups: GROUPS.map(g => ({ g, list: shown.filter(l => l.region === r.id && l.group === g).sort(byOrder) }))
        .filter(x => x.list.length > 0),
    })).filter(r => r.groups.length > 0);
    // The server already sorts these busiest first.
    const other = shown.filter(l => !l.region);
    return { regions, other };
  }, [shown]);

  const totals = useMemo(() => ({
    live: leagues.reduce((n, l) => n + l.liveMatches, 0),
    upcoming: leagues.reduce((n, l) => n + l.upcomingMatches, 0),
    active: leagues.filter(l => l.totalMatches > 0).length,
  }), [leagues]);

  const pill = (on: boolean) => `text-sm px-3.5 py-1.5 rounded-lg border transition-colors ${
    on ? 'border-brand-400 bg-brand-400/15 text-brand-300' : 'border-white/10 text-white/50 hover:border-white/30 hover:text-white'}`;

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-1.5">
        <h1 className="text-2xl sm:text-3xl font-extrabold">Leagues</h1>
        <div className="relative w-full sm:w-72">
          <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/55" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find a competition…"
            aria-label="Find a competition"
            className="input pl-10 bg-pitch-800"
          />
        </div>
      </div>
      <p className="text-white/60 text-sm sm:text-base mb-4 max-w-3xl">
        {loading
          ? 'Loading competitions…'
          : `${leagues.length} competitions · ${totals.active} with fixtures right now — ${totals.live} live, ${totals.upcoming} upcoming.`}
      </p>
      <div className="flex gap-2 mb-6">
        <button className={pill(!activeOnly)} onClick={() => setActiveOnly(false)}>All competitions</button>
        <button className={pill(activeOnly)} onClick={() => setActiveOnly(true)}>With fixtures</button>
      </div>

      {loading ? (
        <LeagueGridSkeleton />
      ) : shown.length === 0 ? (
        <div className="card p-10 text-center">
          <Trophy size={34} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">
            {failed ? 'Could not load the competitions' : leagues.length === 0 ? 'No competitions yet' : 'No competition matches that'}
          </p>
          <p className="text-sm text-white/55 mt-1.5">
            {failed ? 'We couldn’t load this. Try again in a moment.' : leagues.length === 0 ? 'No competitions are listed right now.' : 'Try a country or a shorter name.'}
          </p>
        </div>
      ) : (
        <div className="space-y-10">
          {sections.regions.map(r => (
            <section key={r.id} aria-labelledby={`region-${r.id}`}>
              <h2 id={`region-${r.id}`} className="text-lg sm:text-xl font-extrabold mb-4 flex items-center gap-2">
                <span aria-hidden>{r.icon}</span> {r.label}
              </h2>
              <div className="space-y-6">
                {r.groups.map(({ g, list }) => (
                  <div key={g}>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-white/60 mb-3">{g}</h3>
                    <div className={grid}>
                      {list.map(l => <LeagueCard key={l.id} l={l} />)}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}

          {sections.other.length > 0 && (
            <section aria-labelledby="region-other">
              <h2 id="region-other" className="text-lg sm:text-xl font-extrabold mb-4 flex items-center gap-2">
                <Trophy size={18} className="text-brand-400" /> Other competitions
              </h2>
              <div className={grid}>
                {sections.other.map(l => <LeagueCard key={l.id} l={l} />)}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
