import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Logo } from './Brand.js';
import NewsTicker from './NewsTicker.js';

/**
 * The shell the account pages sit in — sign in and sign up.
 *
 * These routes are outside the app shell (no sidebar, no footer), so this
 * carries the branding, the breaking-news bar and the way back. `min-h-dvh` rather than
 * `min-h-screen`: on mobile Safari `100vh` includes the address bar, which
 * pushes the submit button below the fold.
 */
export default function AuthCard({ title, subtitle, children, footer }: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-pitch-900 flex flex-col">
      <NewsTicker />
      <div className="flex-1 flex flex-col items-center justify-center px-4 py-10">
        <Link to="/" className="mb-7">
          <Logo size="lg" stacked />
        </Link>

        <div className="w-full max-w-md card p-6 sm:p-8 hover:border-white/5">
          <h1 className="text-2xl font-extrabold mb-1">{title}</h1>
          {subtitle && <p className="text-white/60 text-sm mb-6">{subtitle}</p>}
          {children}
        </div>

        {footer && <div className="mt-6 text-center text-sm space-y-2">{footer}</div>}

        <Link
          to="/"
          className="mt-6 inline-flex items-center gap-1.5 text-sm text-white/55 hover:text-brand-300 transition-colors"
        >
          <ArrowLeft size={15} /> Continue as a guest
        </Link>
      </div>
    </div>
  );
}
