import React, { useEffect, useState } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, MonitorPlay, CalendarDays, Trophy, Shield, Star, Radio,
  Menu, X, Wifi, WifiOff, RefreshCw, LogIn, ShieldCheck, Smartphone, Goal, Newspaper, UserRound, Clapperboard,
} from 'lucide-react';
import { useData } from '../context/DataContext.js';
import { useAuth } from '../context/AuthContext.js';
import LogoutButton from './LogoutButton.js';
import { useWatch } from '../context/WatchContext.js';
import { quotaText } from '../lib/watch.js';
import { ROLE_LABEL } from '../types.js';
import { BrandLink } from './Brand.js';
import { isLive } from '../lib/matchStatus.js';
import { myUnread } from '../lib/support.js';

/**
 * Navigation, in the two forms a browser might need it.
 *
 * `<Sidebar />` is the desktop rail — always open, from `lg` up.
 * `<MobileHeader />` is the phone and tablet bar, with the same links behind a
 * drawer.
 */

const NAV = [
  { to: '/',          label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/live',      label: 'Live',      icon: MonitorPlay,     badge: 'live' },
  { to: '/scores',    label: 'Live Scores', icon: Goal },
  { to: '/upcoming',  label: 'Upcoming',  icon: CalendarDays,    badge: 'upcoming' },
  { to: '/leagues',   label: 'Leagues',   icon: Trophy },
  { to: '/teams',     label: 'Teams',     icon: Shield },
  { to: '/highlights', label: 'Highlights', icon: Clapperboard },
  { to: '/news',      label: 'News',      icon: Newspaper },
  { to: '/favorites', label: 'Favorites', icon: Star,            badge: 'favorites' },
  { to: '/app',       label: 'Get the app', icon: Smartphone },
] as const;

function itemClass({ isActive }: { isActive: boolean }) {
  return (
    'flex items-center gap-3.5 px-3.5 py-3 rounded-xl text-[15px] font-bold transition-colors ' +
    (isActive
      ? 'bg-brand-400/12 text-brand-300 ring-1 ring-brand-400/35'
      : 'text-white/65 hover:text-white hover:bg-white/5')
  );
}

/**
 * Support requests with a reply the user has not read. Checked on sign-in,
 * on every page change and every 2 minutes — cheap, and no socket needed.
 */
function useSupportUnread(signedIn: boolean): number {
  const { pathname } = useLocation();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!signedIn) { setUnread(0); return; }
    let alive = true;
    const check = () => myUnread().then((r) => { if (alive) setUnread(r.unread); }).catch(() => {});
    check();
    const t = setInterval(check, 120_000);
    return () => { alive = false; clearInterval(t); };
  }, [signedIn, pathname]);
  return unread;
}

/** Who is signed in, with the way into the admin console for admins. */
function AccountBlock({ onNavigate }: { onNavigate?: () => void }) {
  const { user } = useAuth();
  const { quota } = useWatch();
  const unread = useSupportUnread(Boolean(user));

  if (!user) {
    return (
      <div className="mt-5">
      {quota && <p className="text-[11px] text-white/55 mb-2 px-1">Guest · {quotaText(quota)}</p>}
      <div className="flex gap-2">
        <Link to="/login" onClick={onNavigate} className="btn-ghost flex-1 text-sm text-center px-3 py-2 flex items-center justify-center gap-1.5">
          <LogIn size={15} /> Sign in
        </Link>
        <Link to="/signup" onClick={onNavigate} className="btn-solid flex-1 text-sm text-center px-3 py-2">
          Sign up
        </Link>
      </div>
      </div>
    );
  }

  const isAdmin = user.role === 'admin';
  return (
    <div className="mt-5 rounded-xl bg-white/[0.03] border border-white/5 p-2">
      <div className="flex items-center gap-2.5 px-2 py-1.5">
        <Link to="/profile" onClick={onNavigate} className="flex items-center gap-2.5 flex-1 min-w-0 group" title="My profile">
          <span className="relative w-8 h-8 rounded-full bg-brand-400/15 ring-1 ring-brand-400/30 flex items-center justify-center text-sm font-bold text-brand-300 uppercase shrink-0">
            {user.username.slice(0, 1)}
            {unread > 0 && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-pitch-800" aria-label="New reply from support" />}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-bold truncate group-hover:text-brand-300 transition-colors">{user.username}</span>
            <span className="block text-[11px] text-white/55">{ROLE_LABEL[user.role] ?? 'User'}{quota ? ` · ${quotaText(quota)}` : ''}</span>
          </span>
        </Link>
        <LogoutButton size={17} className="p-1.5 text-white/55 hover:text-red-300 transition-colors" />
      </div>
      <NavLink to="/profile" onClick={onNavigate} className={itemClass}>
        <UserRound size={20} strokeWidth={2.2} />
        <span className="flex-1">Profile &amp; support</span>
        {unread > 0 && <span className="rounded-full bg-red-600 text-white text-[10px] font-bold px-1.5 py-0.5">{unread}</span>}
      </NavLink>
      {isAdmin && (
        <NavLink to="/admin" onClick={onNavigate} className={itemClass}>
          <ShieldCheck size={20} strokeWidth={2.2} />
          <span className="flex-1">Admin</span>
        </NavLink>
      )}
    </div>
  );
}

/** Links, the account block and the feed-status block — shared by both layouts. */
function NavBody({ onNavigate }: { onNavigate?: () => void }) {
  const { matches, favorites, apiStatus, refreshing, refresh, connected } = useData();
  const liveCount = matches.filter(isLive).length;
  const upcomingCount = matches.filter(m => m.status === 'UPCOMING').length;
  const counts: Record<string, { n: number; cls: string }> = {
    live: { n: liveCount, cls: 'bg-red-600 text-white' },
    upcoming: { n: upcomingCount, cls: 'bg-goal-blue/25 text-blue-200' },
    favorites: { n: favorites.length, cls: 'bg-amber-400/20 text-amber-300' },
  };

  return (
    <>
      <nav className="flex flex-col gap-1">
        {NAV.map(({ to, label, icon: Icon, ...rest }) => {
          const badge = 'badge' in rest ? counts[rest.badge] : null;
          return (
            <NavLink key={to} to={to} end={'end' in rest ? rest.end : false} className={itemClass} onClick={onNavigate}>
              <Icon size={20} strokeWidth={2.2} />
              <span className="flex-1">{label}</span>
              {badge && badge.n > 0 && (
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${badge.cls}`}>
                  {badge.n}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* Keeps the account and status blocks at the foot of the desktop rail. */}
      <div className="lg:mt-auto" />

      <AccountBlock onNavigate={onNavigate} />

      <div className="mt-4 pt-4 border-t border-white/5">
        <div className="flex items-center gap-2 px-2">
          {!apiStatus || !apiStatus.available
            ? <WifiOff size={18} className="text-amber-300 shrink-0" />
            : apiStatus.stale
              ? <Wifi size={18} className="text-amber-300 shrink-0" />
              : <Wifi size={18} className="text-green-400 shrink-0" />}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-white/70 truncate">
              {!apiStatus
                ? 'Connecting…'
                : !apiStatus.available
                  ? 'Matches unavailable'
                  : apiStatus.stale
                    ? (apiStatus.feedUpdatedAt ? 'Updates delayed' : 'Matches unavailable')
                    : 'Live updates on'}
            </p>
            <p className="text-[11px] text-white/55 leading-snug">
              {!apiStatus
                ? 'Loading matches'
                : !apiStatus.available
                  ? 'Please check back soon'
                  : apiStatus.stale
                    ? 'Showing the last update'
                    : !connected
                      ? 'Reconnecting…'
                      : `${apiStatus.totalMatchesCount} matches · updating live`}
            </p>
          </div>
          <button
            onClick={() => void refresh()}
            title="Refresh now"
            aria-label="Refresh now"
            className="p-1.5 -mr-1.5 text-white/55 hover:text-brand-300 transition-colors"
          >
            <RefreshCw size={17} className={refreshing ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>
    </>
  );
}

/** Desktop rail. Hidden below `lg`, where MobileHeader takes over. */
export default function Sidebar() {
  return (
    <aside
      className="hidden lg:flex w-72 xl:w-80 shrink-0 h-screen sticky top-0
                 bg-pitch-800 border-r border-white/5 flex-col px-5 py-6 overflow-y-auto"
    >
      <BrandLink size="md" className="mb-8 px-1" />
      <NavBody />
    </aside>
  );
}

/** Phone / tablet bar with a slide-in drawer. */
export function MobileHeader() {
  const [open, setOpen] = useState(false);
  const { matches } = useData();
  const location = useLocation();
  const liveCount = matches.filter(isLive).length;

  // Close on navigation. Without this, tapping a link leaves the drawer sitting
  // over the page it just opened.
  useEffect(() => { setOpen(false); }, [location.pathname]);

  // Freeze the page behind the drawer, and let Escape close it.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <>
      <header className="lg:hidden sticky top-0 z-40 bg-pitch-800/95 backdrop-blur border-b border-white/8 pt-safe">
        <div className="flex items-center gap-3 px-4 h-14">
          <button
            onClick={() => setOpen(true)}
            aria-label="Open menu"
            aria-expanded={open}
            className="p-2 -ml-2 text-white/70 hover:text-white transition-colors"
          >
            <Menu size={24} />
          </button>
          <BrandLink size="sm" className="flex-1 min-w-0" />
          <Link to="/live" className="btn-solid text-sm px-3.5 py-1.5 shrink-0 flex items-center gap-1.5">
            <Radio size={14} className={liveCount ? 'animate-pulse' : ''} />
            {liveCount > 0 ? `${liveCount} live` : 'Live'}
          </Link>
        </div>
      </header>

      {open && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="relative w-[86%] max-w-[320px] h-full bg-pitch-800 border-r border-white/8
                       flex flex-col px-5 py-5 overflow-y-auto pt-safe pb-safe animate-toast-in"
          >
            <div className="flex items-center gap-3 mb-7">
              <BrandLink size="sm" className="flex-1 min-w-0" onClick={() => setOpen(false)} />
              <button onClick={() => setOpen(false)} aria-label="Close menu" className="p-2 -mr-2 text-white/50 hover:text-white transition-colors">
                <X size={22} />
              </button>
            </div>
            <NavBody onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}
    </>
  );
}
