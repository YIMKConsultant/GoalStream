import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search as SearchIcon, SearchX, Trophy, Shield } from 'lucide-react';
import { League, Match, Team } from '../types.js';
import { searchAll } from '../lib/api.js';
import MatchCard, { TeamCrest } from '../components/MatchCard.js';
import { MatchGridSkeleton } from '../components/Skeleton.js';
import LeagueBadge from '../components/LeagueBadge.js';
import { usePageSeo } from '../lib/seo.js';

interface Results { matches: Match[]; teams: Team[]; leagues: League[] }

export default function Search() {
  usePageSeo('/search');
  const [params, setParams] = useSearchParams();
  const initial = params.get('q') ?? '';
  const [q, setQ] = useState(initial);
  const [results, setResults] = useState<Results | null>(null);
  const [loading, setLoading] = useState(Boolean(initial.trim()));

  useEffect(() => {
    const term = initial.trim();
    setQ(initial);
    if (!term) { setResults(null); setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    searchAll(term)
      .then((r) => { if (!cancelled) setResults(r); })
      .catch(() => { if (!cancelled) setResults({ matches: [], teams: [], leagues: [] }); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [initial]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setParams(q.trim() ? { q: q.trim() } : {});
  };

  const total = results ? results.matches.length + results.teams.length + results.leagues.length : 0;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <h1 className="text-2xl sm:text-3xl font-extrabold mb-4">Search</h1>
      <form onSubmit={submit} className="relative mb-8">
        <SearchIcon size={19} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/55" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Teams, leagues, countries…"
          aria-label="Search"
          className="input pl-11 py-3 text-base bg-pitch-800"
        />
      </form>

      {!initial.trim() ? (
        <p className="text-white/60 text-sm">Type a team, competition or country and press Enter.</p>
      ) : loading ? (
        <MatchGridSkeleton count={6} />
      ) : !results || total === 0 ? (
        <div className="card p-10 text-center">
          <SearchX size={34} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">Nothing found for “{initial}”</p>
          <p className="text-sm text-white/55 mt-1.5">Try a shorter name, or browse the leagues instead.</p>
          <Link to="/leagues" className="btn-primary text-sm mt-5 inline-block">Browse leagues</Link>
        </div>
      ) : (
        <div className="space-y-8">
          {results.leagues.length > 0 && (
            <section>
              <h2 className="text-lg font-bold mb-3 flex items-center gap-2"><Trophy size={18} className="text-brand-400" /> Leagues</h2>
              <div className="flex flex-wrap gap-2">
                {results.leagues.map((l) => (
                  <Link key={l.id} to={`/league/${l.id}`} className="card px-4 py-2.5 flex items-center gap-2 text-sm font-semibold">
                    <LeagueBadge logo={l.logo} country={l.country} size="sm" /> {l.name}
                    <span className="text-xs text-white/60 font-normal">{l.country} · {l.upcomingMatches} upcoming</span>
                  </Link>
                ))}
              </div>
            </section>
          )}
          {results.teams.length > 0 && (
            <section>
              <h2 className="text-lg font-bold mb-3 flex items-center gap-2"><Shield size={18} className="text-brand-400" /> Teams</h2>
              <div className="flex flex-wrap gap-2">
                {results.teams.map((t) => (
                  <Link key={t.id} to={`/teams?team=${t.id}`} className="card px-4 py-2.5 flex items-center gap-2 text-sm font-semibold">
                    <TeamCrest team={t} className="w-6 h-6" /> {t.name}
                    <span className="text-xs text-white/60 font-normal">{t.leagueName}</span>
                  </Link>
                ))}
              </div>
            </section>
          )}
          {results.matches.length > 0 && (
            <section>
              <h2 className="text-lg font-bold mb-3">Matches <span className="text-sm text-white/60 font-normal">{results.matches.length}</span></h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
                {results.matches.map((m) => <MatchCard key={m.id} match={m} />)}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
