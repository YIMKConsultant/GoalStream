import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Radio, Tv, ArrowRight, X, ChevronRight } from 'lucide-react';
import { Match } from '../types.js';
import { badge as statusBadge, groupByLeague, hasScore } from '../lib/matchStatus.js';
import LeagueBadge from './LeagueBadge.js';
import { FavoriteButton, TeamCrest } from './MatchCard.js';
import { ShareButton } from './ShareButton.js';
import WatchGate from './WatchGate.js';

/**
 * "Live now" — every in-play match, playable without leaving the page.
 *
 * Opening a card shows the player behind the daily watch limit (WatchGate):
 * nothing is fetched until the viewer presses play. One player at a time.
 * With `byLeague`, the matches are split into one block per competition.
 */

function LiveMatch({ match, active, onToggle, showLeague = true }: {
  match: Match; active: boolean; onToggle: () => void; showLeague?: boolean;
}) {
  const badge = statusBadge(match);
  const toggle = onToggle;

  return (
    <div className={`card p-4 ${active ? 'border-brand-400/60' : ''}`}>
      <div className="flex items-center justify-between gap-3 mb-1">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${badge.cls}`}>{badge.text}</span>
          <Link to={`/match/${match.id}`} className="flex items-center gap-1.5 font-semibold text-sm truncate hover:text-brand-300">
            <TeamCrest team={match.homeTeam} className="w-5 h-5" />
            {match.homeTeam.name}
            <span className="text-white/55"> vs </span>
            {match.awayTeam.name}
            <TeamCrest team={match.awayTeam} className="w-5 h-5" />
          </Link>
        </div>
        <span className={`text-lg font-black tabular-nums shrink-0 ${hasScore(match) ? '' : 'text-white/55'}`}>
          {hasScore(match) ? match.homeScore : '–'}<span className="text-white/50"> : </span>{hasScore(match) ? match.awayScore : '–'}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-white/60 truncate">{showLeague && match.league.name}</p>
        <div className="flex items-center gap-1 shrink-0">
          <ShareButton match={match} size={14} />
          <FavoriteButton matchId={match.id} size={14} />
          <button
            onClick={toggle}
            className={`flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border transition-colors ${
              active
                ? 'border-brand-400 text-brand-300 bg-brand-400/10'
                : 'border-white/10 text-white/70 hover:border-brand-400 hover:text-brand-300'
            }`}
          >
            {active ? <><X size={13} /> Close</> : <><Tv size={13} /> Watch here</>}
          </button>
        </div>
      </div>

      {active && (
        <div className="mt-3">
          <WatchGate match={match} title={`${match.homeTeam.name} vs ${match.awayTeam.name}`} />
        </div>
      )}
    </div>
  );
}

export default function LiveNow({
  matches,
  title = 'Live now',
  byLeague = false,
  linkToLive = true,
}: {
  matches: Match[];
  title?: string;
  byLeague?: boolean;
  /** The "Live page" shortcut; off on the Live page itself. */
  linkToLive?: boolean;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);

  if (matches.length === 0) return null;

  const cards = (ms: Match[]) => (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
      {ms.map((m) => (
        <LiveMatch
          key={m.id}
          match={m}
          active={activeId === m.id}
          showLeague={!byLeague}
          onToggle={() => setActiveId(cur => (cur === m.id ? null : m.id))}
        />
      ))}
    </div>
  );

  return (
    <section className="mb-8">
      <div className="flex items-center gap-2 mb-1 flex-wrap">
        <Radio size={18} className="text-red-400 animate-pulse shrink-0" />
        <h2 className="text-lg font-bold">{title}</h2>
        <span className="text-xs bg-red-600/20 text-red-400 px-2 py-0.5 rounded-full">
          {matches.length} {matches.length === 1 ? 'match' : 'matches'}
        </span>
        {!byLeague && linkToLive && (
          <Link to="/live" className="ml-auto text-sm text-brand-300 hover:underline flex items-center gap-1 shrink-0">
            Live page <ArrowRight size={14} />
          </Link>
        )}
      </div>
      <p className="text-white/60 text-sm mb-3">In play right now — tap Watch here to play without leaving the page.</p>
      {byLeague
        ? Object.entries(groupByLeague(matches)).map(([name, ms]) => (
            <div key={name} className="mb-5 last:mb-0">
              <div className="flex items-center gap-2 mb-2.5">
                <LeagueBadge logo={ms[0].league.logo} country={ms[0].league.country} size="sm" />
                <Link to={`/league/${ms[0].league.id}`} className="group flex items-center gap-1 min-w-0">
                  <h3 className="font-bold truncate group-hover:text-brand-300 transition-colors">{name}</h3>
                  <ChevronRight size={16} className="text-white/55 group-hover:text-brand-300 shrink-0" />
                </Link>
                <span className="text-xs text-white/60 hidden sm:inline">{ms[0].league.country}</span>
                <span className="ml-auto text-xs text-red-400 shrink-0">{ms.length} live</span>
              </div>
              {cards(ms)}
            </div>
          ))
        : cards(matches)}
    </section>
  );
}
