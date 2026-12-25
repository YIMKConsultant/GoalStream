import React from 'react';
import { Link } from 'react-router-dom';
import { Clock, Tv, MapPin } from 'lucide-react';
import { Match } from '../types.js';
import { FavoriteButton, TeamCrest } from './MatchCard.js';
import { ShareButton } from './ShareButton.js';
import { badge as statusBadge, hasScore, isLive, kickoffTime, timeUntil } from '../lib/matchStatus.js';

/**
 * One fixture as a list row — the shape used wherever many matches from one
 * competition sit under a heading (Live, Upcoming, a league's fixture list).
 * Clicking anywhere opens the match; the Watch button says so more loudly.
 */
export default function MatchRow({ match, showLeague = false }: { match: Match; showLeague?: boolean }) {
  const live = isLive(match);
  const badge = statusBadge(match);
  const until = !live && match.status === 'UPCOMING' ? timeUntil(match.startTime) : null;

  return (
    <Link to={`/match/${match.id}`} className="card block p-4 hover:bg-pitch-700/60">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {live ? (
            <span className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${badge.cls}`}>
              {badge.text}
            </span>
          ) : match.status === 'FINISHED' ? (
            <span className="px-2 py-0.5 rounded-full text-white/70 text-[10px] font-bold bg-white/10 shrink-0">FT</span>
          ) : (
            <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-blue-200 text-[10px] font-bold bg-blue-700/60 shrink-0">
              <Clock size={11} /> {kickoffTime(match.startTime)}
            </span>
          )}
          <span className="flex items-center gap-2 min-w-0">
            <TeamCrest team={match.homeTeam} className="w-6 h-6 hidden sm:block" />
            <span className="font-semibold truncate text-sm sm:text-base">
              {match.homeTeam.name} <span className="text-white/55">vs</span> {match.awayTeam.name}
            </span>
            <TeamCrest team={match.awayTeam} className="w-6 h-6 hidden sm:block" />
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0 self-end sm:self-auto">
          {showLeague && (
            <span className="text-xs text-white/60 hidden md:block truncate max-w-[180px]">{match.league.name}</span>
          )}
          {live || match.status === 'FINISHED' ? (
            <span className={`text-lg sm:text-xl font-black tabular-nums ${hasScore(match) ? '' : 'text-white/55'}`}>
              {hasScore(match) ? match.homeScore : '–'}<span className="text-white/50"> : </span>{hasScore(match) ? match.awayScore : '–'}
            </span>
          ) : (
            until && <span className="text-xs text-white/60 hidden sm:block">{until}</span>
          )}
          <ShareButton match={match} />
          <FavoriteButton matchId={match.id} />
          <span className="btn-ghost flex items-center gap-1.5 text-sm px-3 py-1.5">
            <Tv size={14} /> {live ? 'Watch' : 'Open'}
          </span>
        </div>
      </div>
      {match.venue && match.venue !== 'TBA' && (
        <p className="mt-2 text-[11px] text-white/55 flex items-center gap-1"><MapPin size={11} /> {match.venue}</p>
      )}
    </Link>
  );
}
