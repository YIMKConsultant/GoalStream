import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Star, Trash2 } from 'lucide-react';
import { useData } from '../context/DataContext.js';
import MatchCard from '../components/MatchCard.js';
import { MatchGridSkeleton } from '../components/Skeleton.js';
import { isLive, isUpcoming, isFinished, sortByKickoff } from '../lib/matchStatus.js';
import { usePageSeo } from '../lib/seo.js';

export default function Favorites() {
  usePageSeo('/favorites');
  const { matches, favorites, clearFavorites, loading } = useData();

  const saved = useMemo(() => matches.filter(m => favorites.includes(m.id)), [matches, favorites]);
  const live = saved.filter(isLive);
  const upcoming = sortByKickoff(saved.filter(isUpcoming));
  const finished = saved.filter(isFinished);
  const gone = favorites.length - saved.length;

  const grid = 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4';

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-1.5">
        <h1 className="text-2xl sm:text-3xl font-extrabold flex items-center gap-2.5">
          <Star size={26} className="text-amber-300 fill-amber-300" /> Favorites
        </h1>
        {favorites.length > 0 && (
          <button onClick={clearFavorites} className="btn-danger text-sm flex items-center gap-1.5">
            <Trash2 size={14} /> Clear all
          </button>
        )}
      </div>
      <p className="text-white/60 text-sm mb-6 max-w-3xl">
        Matches you starred, kept on this device. {gone > 0 && `${gone} of them ${gone === 1 ? 'is' : 'are'} no longer listed.`}
      </p>

      {loading ? (
        <MatchGridSkeleton count={4} />
      ) : saved.length === 0 ? (
        <div className="card p-10 text-center">
          <Star size={34} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">No favourites yet</p>
          <p className="text-sm text-white/55 mt-1.5 max-w-md mx-auto">
            Tap the star on any match and it will be kept here — handy for following a fixture through kickoff.
          </p>
          <div className="flex flex-wrap gap-2.5 justify-center mt-5">
            <Link to="/upcoming" className="btn-primary text-sm">Upcoming fixtures</Link>
            <Link to="/live" className="btn-ghost text-sm">Live now</Link>
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          {live.length > 0 && (
            <section>
              <h2 className="text-lg font-bold mb-3 flex items-center gap-2"><span className="live-dot" /> Live</h2>
              <div className={grid}>{live.map((m) => <MatchCard key={m.id} match={m} />)}</div>
            </section>
          )}
          {upcoming.length > 0 && (
            <section>
              <h2 className="text-lg font-bold mb-3 text-blue-400">Upcoming</h2>
              <div className={grid}>{upcoming.map((m) => <MatchCard key={m.id} match={m} />)}</div>
            </section>
          )}
          {finished.length > 0 && (
            <section>
              <h2 className="text-lg font-bold mb-3 text-white/80">Results</h2>
              <div className={grid}>{finished.map((m) => <MatchCard key={m.id} match={m} />)}</div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
