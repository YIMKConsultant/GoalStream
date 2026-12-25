import React from 'react';
import { Link } from 'react-router-dom';
import { Star } from 'lucide-react';
import { Match } from '../types.js';
import { useData } from '../context/DataContext.js';
import { ShareButton } from './ShareButton.js';
import { badge as statusBadge, hasScore, isUpcoming, kickoffTime, kickoffDate } from '../lib/matchStatus.js';

/** A crest that degrades to an initials disc when the image is missing or 404s. */
export function TeamCrest({ team, className = 'w-12 h-12' }: { team: { name: string; shortName: string; logo?: string }; className?: string }) {
  const [failed, setFailed] = React.useState(false);
  // A list row can be reused for another club: a new crest gets a fresh try.
  React.useEffect(() => setFailed(false), [team.logo]);
  if (!team.logo || failed) {
    return (
      <span className={`${className} rounded-full bg-white/5 ring-1 ring-white/10 flex items-center justify-center text-[10px] font-bold text-white/50 shrink-0`}>
        {team.shortName}
      </span>
    );
  }
  return (
    <img
      src={team.logo}
      alt=""
      className={`${className} object-contain shrink-0 [image-rendering:auto]`}
      decoding="async"
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

/** The favourite star, usable on any card without stealing the card's click. */
export function FavoriteButton({ matchId, size = 15, className = '' }: { matchId: string; size?: number; className?: string }) {
  const { isFavorite, toggleFavorite } = useData();
  const fav = isFavorite(matchId);
  return (
    <button
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleFavorite(matchId); }}
      title={fav ? 'Remove from favorites' : 'Add to favorites'}
      aria-label={fav ? 'Remove from favorites' : 'Add to favorites'}
      aria-pressed={fav}
      className={`p-1 min-w-6 min-h-6 inline-flex items-center justify-center rounded-md transition-colors ${fav ? 'text-amber-300' : 'text-white/55 hover:text-amber-300'} ${className}`}
    >
      <Star size={size} className={fav ? 'fill-amber-300' : ''} />
    </button>
  );
}

// One team as a centered column: crest above, name below.
function Team({ team }: { team: Match['homeTeam'] }) {
  return (
    <div className="flex flex-col items-center gap-2 text-center min-w-0">
      <TeamCrest team={team} />
      <span className="text-sm font-semibold leading-tight line-clamp-2">{team.name}</span>
    </div>
  );
}

export default function MatchCard({ match }: { match: Match }) {
  const badge = statusBadge(match);
  const scheduled = isUpcoming(match);

  return (
    <Link to={`/match/${match.id}`} className="card block p-5 hover:scale-[1.01] transition-transform min-h-[168px]">
      {/* Header */}
      <div className="flex items-center justify-between mb-5 text-xs gap-2">
        <span className="text-white/60 truncate">{match.league.name}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          {(match.streamCount ?? match.streams?.length ?? 0) > 0 && <span className="text-brand-400 font-semibold">▶ Watch</span>}
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${badge.cls}`}>{badge.text}</span>
          <ShareButton match={match} size={14} />
          <FavoriteButton matchId={match.id} size={14} className="-mr-1" />
        </div>
      </div>

      {/* Teams + centre (score or kickoff) */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        <Team team={match.homeTeam} />

        <div className="flex flex-col items-center justify-center px-1">
          {scheduled ? (
            <>
              <span className="text-base font-bold tabular-nums">{kickoffTime(match.startTime)}</span>
              <span className="text-[11px] text-white/60">{kickoffDate(match.startTime)}</span>
            </>
          ) : (
            <span className={`text-3xl font-black tabular-nums whitespace-nowrap ${hasScore(match) ? '' : 'text-white/55'}`}
                  title={hasScore(match) ? undefined : 'Live score unavailable'}>
              {hasScore(match) ? match.homeScore : '–'}<span className="text-white/50 px-1">:</span>{hasScore(match) ? match.awayScore : '–'}
            </span>
          )}
        </div>

        <Team team={match.awayTeam} />
      </div>
    </Link>
  );
}
