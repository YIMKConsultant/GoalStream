import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { Match } from '../types.js';
import MatchRow from './MatchRow.js';
import { groupByLeague } from '../lib/matchStatus.js';

/**
 * A set of matches split into per-competition sections, each heading linking
 * to that league's page. `badgeFor` renders whatever count or time belongs
 * beside the name.
 */
export default function LeagueSections({
  matches,
  badgeFor,
}: {
  matches: Match[];
  badgeFor?: (matches: Match[]) => React.ReactNode;
}) {
  const groups = groupByLeague(matches);
  return (
    <>
      {Object.entries(groups).map(([name, ms]) => (
        <section key={name} className="mb-6">
          <div className="flex items-center gap-2 mb-3">
            <Link to={`/league/${ms[0].league.id}`} className="group flex items-center gap-1 min-w-0">
              <h3 className="text-lg font-bold truncate group-hover:text-brand-300 transition-colors">{name}</h3>
              <ChevronRight size={16} className="text-white/55 group-hover:text-brand-300 shrink-0" />
            </Link>
            <span className="text-xs text-white/60 hidden sm:inline">{ms[0].league.country}</span>
            {badgeFor?.(ms)}
          </div>
          <div className="flex flex-col gap-3">
            {ms.map((m) => <MatchRow key={m.id} match={m} />)}
          </div>
        </section>
      ))}
    </>
  );
}
