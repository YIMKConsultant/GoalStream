import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Shield, Search, CalendarDays, Trophy, X } from 'lucide-react';
import { useData } from '../context/DataContext.js';
import { Team } from '../types.js';
import MatchCard, { TeamCrest } from '../components/MatchCard.js';
import { LeagueGridSkeleton } from '../components/Skeleton.js';
import { isLive, sortByKickoff } from '../lib/matchStatus.js';
import { usePageSeo } from '../lib/seo.js';

function TeamCard({ team, active, live, onSelect }: { team: Team; active: boolean; live: boolean; onSelect: () => void }) {
  return (
    <button
      onClick={onSelect}
      className={`card text-left p-4 flex items-center gap-3.5 w-full ${active ? 'border-brand-400/60 shadow-brand' : ''}`}
    >
      <TeamCrest team={team} className="w-11 h-11" />
      <div className="min-w-0 flex-1">
        <p className="font-bold leading-tight line-clamp-2">{team.name}</p>
        <p className="text-xs text-white/60 truncate mt-0.5">
          {team.leagueName} · {team.matchCount} {team.matchCount === 1 ? 'fixture' : 'fixtures'}
          {live && <span className="text-red-400 font-bold"> · live</span>}
        </p>
      </div>
    </button>
  );
}

/**
 * Every club that appears in the fixtures feed, with its matches. The feed
 * carries nothing else about a club, so nothing else is shown.
 */
export default function Teams() {
  usePageSeo('/teams');
  const { teams, matches, loading } = useData();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('team');
  const [q, setQ] = useState('');

  const liveTeamIds = useMemo(() => {
    const ids = new Set<string>();
    for (const m of matches.filter(isLive)) { ids.add(m.homeTeam.id); ids.add(m.awayTeam.id); }
    return ids;
  }, [matches]);

  const shown = useMemo(() => {
    if (!q.trim()) return teams;
    const needle = q.toLowerCase();
    return teams.filter(t => (t.name + ' ' + t.shortName + ' ' + t.leagueName + ' ' + t.country).toLowerCase().includes(needle));
  }, [teams, q]);

  const selected = teams.find(t => t.id === selectedId) ?? null;
  const teamMatches = useMemo(
    () => selected ? sortByKickoff(matches.filter(m => m.homeTeam.id === selected.id || m.awayTeam.id === selected.id)) : [],
    [matches, selected],
  );

  const select = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('team', id); else next.delete('team');
    setParams(next, { replace: true });
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-1.5">
        <h1 className="text-2xl sm:text-3xl font-extrabold flex items-center gap-2.5"><Shield size={26} className="text-brand-400" /> Teams</h1>
        <div className="relative w-full sm:w-72">
          <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/55" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a club…" aria-label="Find a club" className="input pl-10 bg-pitch-800" />
        </div>
      </div>
      <p className="text-white/60 text-sm mb-6 max-w-3xl">
        {loading ? 'Loading clubs…' : `${teams.length} clubs with an upcoming or recent fixture. Pick one to see its matches.`}
      </p>

      {selected && (
        <section className="mb-8">
          <div className="card p-5 mb-5 flex flex-wrap items-center gap-4">
            <TeamCrest team={selected} className="w-16 h-16" />
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-extrabold">{selected.name}</h2>
              <p className="text-sm text-white/60 mt-1">{selected.leagueName} · {selected.country}</p>
            </div>
            <Link to={`/league/${selected.leagueId}`} className="btn-ghost text-sm flex items-center gap-1.5"><Trophy size={14} /> League</Link>
            <button onClick={() => select(null)} className="btn-ghost text-sm flex items-center gap-1.5"><X size={14} /> Close</button>
          </div>
          <h3 className="text-lg font-bold mb-3 flex items-center gap-2"><CalendarDays size={18} className="text-blue-400" /> Fixtures</h3>
          {teamMatches.length === 0 ? (
            <p className="text-white/60 text-sm">No fixtures for {selected.name} right now.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
              {teamMatches.map((m) => <MatchCard key={m.id} match={m} />)}
            </div>
          )}
        </section>
      )}

      {loading ? (
        <LeagueGridSkeleton count={8} />
      ) : shown.length === 0 ? (
        <div className="card p-10 text-center">
          <Shield size={34} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">{teams.length === 0 ? 'No clubs listed right now' : 'No club matches that'}</p>
          <p className="text-sm text-white/55 mt-1.5">{teams.length === 0 ? 'Clubs appear as soon as fixtures load.' : 'Try a shorter name.'}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
          {shown.map((t) => (
            <TeamCard key={t.id} team={t} active={t.id === selectedId} live={liveTeamIds.has(t.id)} onSelect={() => select(t.id === selectedId ? null : t.id)} />
          ))}
        </div>
      )}
    </div>
  );
}
