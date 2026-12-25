import React from 'react';
import { Link } from 'react-router-dom';
import { LEGAL, LEGAL_LINKS } from '../lib/legal.js';

/** Page footer — the about blurb, the legal line and the quick links. */
export default function Footer() {
  return (
    <footer className="mt-12 border-t border-white/5 bg-pitch-800/40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <p className="font-extrabold text-lg mb-2">
              <span className="text-white">Goal</span>
              <span className="wordmark-accent">Stream</span>
            </p>
            <p className="text-sm text-white/60 max-w-md">
              Live scores and upcoming fixtures for every league, free. Watch live matches as a guest, or create a free account to watch more.
            </p>
          </div>

          <nav aria-label="Footer" className="text-sm space-y-2">
            <p className="font-bold text-white/80 mb-3">Watch</p>
            {[
              ['/live', 'Live now'],
              ['/upcoming', 'Upcoming fixtures'],
              ['/leagues', 'Leagues'],
              ['/favorites', 'Favorites'],
              ['/app', 'Get the app'],
            ].map(([to, label]) => (
              <Link key={to} to={to} className="block text-white/60 hover:text-brand-300 transition-colors">
                {label}
              </Link>
            ))}
          </nav>

          <nav aria-label="More" className="text-sm space-y-2">
            <p className="font-bold text-white/80 mb-3">More</p>
            {[
              ['/scores', 'Live scores'],
              ['/news', 'News'],
              ['/teams', 'Teams'],
              ['/contact', 'Help & support'],
            ].map(([to, label]) => (
              <Link key={to} to={to} className="block text-white/60 hover:text-brand-300 transition-colors">
                {label}
              </Link>
            ))}
          </nav>
        </div>

        <nav aria-label="Legal" className="pt-6 border-t border-white/5">
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
            {LEGAL_LINKS.map(([to, label]) => (
              <li key={to}><Link to={to} className="text-white/60 hover:text-brand-300 transition-colors">{label}</Link></li>
            ))}
          </ul>
        </nav>

        <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
          <p className="text-xs text-white/55 max-w-3xl">
            GoalStream is independent and not affiliated with any league, club or broadcaster. Team names and badges belong to their owners.
          </p>
          <p className="text-xs text-white/50 shrink-0">© {new Date().getFullYear()} GoalStream</p>
        </div>
      </div>
    </footer>
  );
}
