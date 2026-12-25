import { useEffect, useMemo, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { MapPin, SearchX, ArrowLeft, Clock } from 'lucide-react';
import { useData } from '../context/DataContext.js';
import { Match as MatchType } from '../types.js';
import { fetchMatchById } from '../lib/api.js';
import WatchGate from '../components/WatchGate.js';
import AdSlot from '../components/AdSlot.js';
import { FavoriteButton, TeamCrest } from '../components/MatchCard.js';
import { ShareButton } from '../components/ShareButton.js';
import { PlayerSkeleton, Skeleton, SkeletonGroup } from '../components/Skeleton.js';
import { badge, hasScore, isLive, isUpcoming, formatDateTime, scoreText, timeUntil } from '../lib/matchStatus.js';
import { SITE_URL, useSeo, type Seo } from '../lib/seo.js';

const STATUS_COLOR: Record<MatchType['status'], string> = {
  LIVE: 'text-red-400', HT: 'text-amber-300', FINISHED: 'text-white/60', UPCOMING: 'text-blue-400',
};

function matchSeo(match: MatchType): Seo {
  const { homeTeam: home, awayTeam: away, league } = match;
  const score = match.status === 'UPCOMING' || !hasScore(match) ? 'vs' : scoreText(match, '–');
  const kickoff = new Date(match.startTime).toLocaleString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short',
  });
  const state = isUpcoming(match) ? `kicks off ${kickoff}` : match.status === 'FINISHED' ? `full time ${scoreText(match, '–')}` : 'live score and match minute';
  const venue = match.venue && match.venue !== 'TBA' ? match.venue : null;
  return {
    title: `${home.name} ${score} ${away.name} — ${league.name} — GoalStream`,
    description: `${home.name} vs ${away.name} in the ${league.name}: ${state}${venue ? ` at ${venue}` : ''}. Follow the score and updates on GoalStream.`,
    path: `/match/${match.id}`,
    // Only what the page shows: the fixture, its teams, kickoff and venue.
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'SportsEvent',
      name: `${home.name} vs ${away.name}`,
      sport: 'Football',
      startDate: match.startTime,
      url: `${SITE_URL}/match/${match.id}`,
      homeTeam: { '@type': 'SportsTeam', name: home.name },
      awayTeam: { '@type': 'SportsTeam', name: away.name },
      superEvent: { '@type': 'SportsEvent', name: league.name, url: `${SITE_URL}/league/${league.id}` },
      ...(venue ? { location: { '@type': 'Place', name: venue } } : {}),
    },
  };
}

export default function Match() {
  const { id = '' } = useParams();
  const { matches } = useData();
  const navigate = useNavigate();
  const fromFeed = useMemo(() => matches.find(m => m.id === id) ?? null, [matches, id]);

  const [fetched, setFetched] = useState<MatchType | null>(null);
  const [loading, setLoading] = useState(!fromFeed);

  // The polled feed is the source of truth for score and minute; a direct fetch
  // covers a deep link that lands before the first poll has completed.
  useEffect(() => {
    let cancelled = false;
    setFetched(null);
    setLoading(!fromFeed);
    fetchMatchById(id)
      .then((m) => {
        if (cancelled) return;
        // An old "rapid-…" link: show the match under its current opaque id.
        if (m.id !== id) { navigate(`/match/${m.id}`, { replace: true }); return; }
        setFetched(m);
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const match = fromFeed ?? fetched;

  // The tab title follows the score, so a shared or bookmarked tab reads as
  // the match rather than the site.
  useSeo(loading && !match ? null : match ? matchSeo(match) : {
    title: 'Match not found — GoalStream',
    description: 'This match is no longer in the GoalStream feed.',
    noindex: true,
  });

  if (loading && !match) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <SkeletonGroup label="Loading match">
          <Skeleton className="h-3.5 w-32 mb-2" />
          <Skeleton className="h-3 w-44 mb-6" />
          <div className="card p-6 mb-6 flex items-center justify-between gap-4">
            {[0, 1].map((i) => (
              <div key={i} className="flex flex-col items-center gap-2 flex-1">
                <Skeleton className="h-16 w-16 rounded-full" />
                <Skeleton className="h-4 w-24" />
              </div>
            ))}
          </div>
        </SkeletonGroup>
        <PlayerSkeleton />
      </div>
    );
  }

  if (!match) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-16">
        <div className="card p-10 text-center">
          <SearchX size={34} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">Match not found</p>
          <p className="text-sm text-white/55 mt-1.5">It may have finished a while ago, or the link is out of date.</p>
          <Link to="/live" className="btn-primary text-sm mt-5 inline-block">Go to Live</Link>
        </div>
      </div>
    );
  }

  const live = isLive(match);
  const b = badge(match);
  const title = `${match.homeTeam.name} vs ${match.awayTeam.name}`;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <Link to={`/league/${match.league.id}`} className="inline-flex items-center gap-1 text-sm text-white/60 hover:text-brand-300 mb-3">
        <ArrowLeft size={14} /> {match.league.name}
      </Link>
      <div className="flex items-center justify-between gap-3 mb-6">
        <div className="min-w-0">
          <h1 className="font-bold text-base sm:text-lg leading-snug">{title}</h1>
          <p className="text-white/55 text-xs">{formatDateTime(match.startTime)}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <ShareButton match={match} size={18} label className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10" />
          <FavoriteButton matchId={match.id} size={20} className="p-2 rounded-lg bg-white/5 hover:bg-white/10" />
        </div>
      </div>

      {/* Score board */}
      <div className="card p-4 sm:p-6 mb-6">
        <div className="flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex flex-col items-center gap-2 flex-1 min-w-0">
            <TeamCrest team={match.homeTeam} className="w-12 h-12 sm:w-16 sm:h-16" />
            <span className="font-bold text-center text-sm sm:text-lg break-words">{match.homeTeam.name}</span>
          </div>

          <div className="flex flex-col items-center shrink-0">
            {isUpcoming(match) ? (
              <>
                <div className="text-2xl sm:text-4xl font-black tracking-tight tabular-nums">
                  {new Date(match.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </div>
                <span className="text-sm font-semibold mt-1 text-blue-400 flex items-center gap-1">
                  <Clock size={13} /> {timeUntil(match.startTime) ?? 'Upcoming'}
                </span>
              </>
            ) : (
              <>
                <div className={`text-3xl sm:text-5xl font-black tracking-tight tabular-nums transition-colors ${hasScore(match) ? '' : 'text-white/50'}`}
                     aria-live="polite">
                  {hasScore(match) ? match.homeScore : '–'} <span className="text-white/50">:</span> {hasScore(match) ? match.awayScore : '–'}
                </div>
                <span className={`text-sm font-semibold mt-1 ${STATUS_COLOR[match.status]}`}>
                  {match.status === 'HT' ? 'HALF TIME' : match.status === 'LIVE' ? (match.minute ? `${match.minute}' LIVE` : 'LIVE') : 'FULL TIME'}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-col items-center gap-2 flex-1 min-w-0">
            <TeamCrest team={match.awayTeam} className="w-12 h-12 sm:w-16 sm:h-16" />
            <span className="font-bold text-center text-sm sm:text-lg break-words">{match.awayTeam.name}</span>
          </div>
        </div>

        {match.venue && match.venue !== 'TBA' && (
          <div className="mt-4 pt-4 border-t border-white/5 flex flex-wrap gap-4 text-xs text-white/55">
            <span className="flex items-center gap-1.5"><MapPin size={13} /> {match.venue}</span>
          </div>
        )}
      </div>

      <AdSlot placement="match_above_player" className="mb-6" />

      {/* Stream player — behind the daily watch limit (components/WatchGate.tsx) */}
      <div className="mb-8">
        <h2 className="text-lg font-bold mb-3">Watch</h2>
        <WatchGate match={match} title={title} />
      </div>

      {/* Below the player, never over it. */}
      <AdSlot placement="match_below_player" className="mb-8" />
    </div>
  );
}
