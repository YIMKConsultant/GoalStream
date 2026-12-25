import React from 'react';
import { Link } from 'react-router-dom';
import { MapPinOff } from 'lucide-react';
import { useSeo } from '../lib/seo.js';

/**
 * An address that is not a page. Kept out of the index (the server answers
 * these with a 404 status as well — see deploy/Caddyfile), with the ways on.
 */
export default function NotFound() {
  useSeo({ title: 'Page not found — GoalStream', description: 'This page does not exist on GoalStream.', noindex: true });
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16">
      <div className="card hover:border-white/5 p-10 text-center">
        <MapPinOff size={34} className="mx-auto text-white/55 mb-3" />
        <h1 className="text-2xl font-extrabold">Page not found</h1>
        <p className="text-sm text-white/55 mt-2">The link may be mistyped, or the page has moved.</p>
        <div className="flex flex-wrap gap-2.5 justify-center mt-6">
          <Link to="/" className="btn-primary text-sm">Go to the dashboard</Link>
          <Link to="/live" className="btn-ghost text-sm">Live now</Link>
          <Link to="/leagues" className="btn-ghost text-sm">Leagues</Link>
        </div>
      </div>
    </div>
  );
}
