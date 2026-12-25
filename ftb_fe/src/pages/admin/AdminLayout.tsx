import React, { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ArrowLeft, BarChart3, Gauge, LayoutDashboard, LifeBuoy, Megaphone, Settings, ShieldCheck, Smartphone, Tv, Users } from 'lucide-react';
import { adminTicketSummary } from '../../lib/support.js';
import { useCan, type Permission } from '../../lib/permissions.js';
import { useAuth } from '../../context/AuthContext.js';
import { Wordmark } from '../../components/Brand.js';
import LogoutButton from '../../components/LogoutButton.js';

/** Each tab shows only to admins with one of its permissions (the server enforces the same). */
const TABS: { to: string; label: string; icon: typeof Users; end: boolean; perms: Permission[] }[] = [
  { to: '/admin',          label: 'Overview', icon: LayoutDashboard, end: true,  perms: [] },
  { to: '/admin/users',    label: 'Users',    icon: Users,           end: false, perms: ['users', 'access'] },
  { to: '/admin/ads',      label: 'Ads',      icon: Megaphone,       end: false, perms: ['ads'] },
  { to: '/admin/apps',     label: 'App',      icon: Smartphone,      end: false, perms: ['apps'] },
  { to: '/admin/limits',   label: 'Limits',   icon: Gauge,           end: false, perms: ['limits'] },
  { to: '/admin/activity', label: 'Activity', icon: BarChart3,       end: false, perms: ['activity'] },
  { to: '/admin/streams',  label: 'Streams',  icon: Tv,              end: false, perms: ['matches'] },
  { to: '/admin/tickets',  label: 'Tickets',  icon: LifeBuoy,        end: false, perms: ['tickets'] },
  { to: '/admin/settings', label: 'Settings', icon: Settings,        end: false, perms: ['settings', 'ads'] },
];

function tabClass({ isActive }: { isActive: boolean }) {
  return (
    'flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors ' +
    (isActive
      ? 'bg-brand-400/15 text-brand-300 ring-1 ring-brand-400/40'
      : 'text-white/55 hover:text-white hover:bg-white/5')
  );
}

/** Tickets with a user message no admin has opened yet — the badge on the Tickets tab. */
function useUnreadTickets(enabled: boolean): number {
  const { pathname } = useLocation();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const check = () => adminTicketSummary().then((s) => { if (alive) setN(s.unread); }).catch(() => {});
    check();
    const t = setInterval(check, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, [enabled, pathname]);
  return n;
}

export default function AdminLayout() {
  const { user, logout, refreshUser } = useAuth();
  // Whether this session passed the admin code step comes from the server
  // (GET /auth/me). Wait for that answer before loading any admin data.
  const [checked, setChecked] = useState(user?.two_factor !== undefined);
  const can = useCan();
  const unreadTickets = useUnreadTickets(checked && user?.role === 'admin' && user.two_factor !== false && can('tickets'));
  useEffect(() => {
    if (checked) return;
    let alive = true;
    void refreshUser().finally(() => { if (alive) setChecked(true); });
    return () => { alive = false; };
  }, [checked, refreshUser]);


  // Server-side checks are the real gate (every /api/admin route requires
  // them); this just keeps the UI out of the way for everyone else.
  if (!user) return <Navigate to="/login" replace state={{ from: '/admin' }} />;
  if (user.role !== 'admin') return <Navigate to="/" replace />;

  if (!checked) {
    return (
      <div className="min-h-dvh bg-pitch-900 flex items-center justify-center">
        <span className="h-8 w-8 rounded-full border-2 border-white/15 border-t-brand-400 animate-spin" aria-label="Checking your sign-in" />
      </div>
    );
  }

  // Signed in without the admin code step (e.g. before 2FA existed, or via
  // the phone app): the server refuses every admin call, so ask to re-verify.
  if (user.two_factor === false) {
    return (
      <div className="min-h-dvh bg-pitch-900 flex items-center justify-center px-4">
        <div className="w-full max-w-md card p-7 text-center hover:border-white/5">
          <span className="mx-auto mb-4 w-12 h-12 rounded-full bg-brand-400/15 ring-1 ring-brand-400/30 flex items-center justify-center text-brand-300">
            <ShieldCheck size={22} />
          </span>
          <h1 className="text-xl font-extrabold">Confirm it's you</h1>
          <p className="text-sm text-white/50 mt-2">
            The admin console needs two-step sign-in: your password and a 6-digit code sent to your email.
            Sign in again to get a code.
          </p>
          <div className="mt-6 grid grid-cols-2 gap-2.5">
            <Link to="/" className="btn-ghost py-2.5">Back to site</Link>
            <button onClick={() => void logout('/login')} className="btn-primary py-2.5">Sign in again</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-pitch-900">
      <header className="border-b border-white/10 bg-pitch-800/85 backdrop-blur sticky top-0 z-40 pt-safe">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5">
          <div className="flex items-center gap-3 mb-3.5">
            <Link to="/" className="text-white/40 hover:text-brand-300 transition-colors shrink-0" title="Back to the site" aria-label="Back to the site">
              <ArrowLeft size={21} />
            </Link>

            <div className="flex items-baseline gap-2 min-w-0">
              <span className="hidden sm:block"><Wordmark size="sm" /></span>
              <h1 className="text-lg sm:text-xl font-extrabold truncate">Admin</h1>
            </div>

            <span className="pill bg-brand-400/15 text-brand-300 ring-brand-400/30 shrink-0">
              <ShieldCheck size={13} />
              <span className="hidden sm:inline">Admin</span>
            </span>

            <span className="ml-auto text-sm text-white/45 truncate hidden sm:block">{user.username}</span>
            <LogoutButton className="ml-auto sm:ml-0 p-1.5 text-white/40 hover:text-red-300 transition-colors" />
          </div>

          <nav className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1">
            {TABS.filter((t) => !t.perms.length || can(...t.perms)).map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} className={tabClass}>
                <Icon size={15} /> {label}
                {to === '/admin/tickets' && unreadTickets > 0 && (
                  <span className="rounded-full bg-red-600 text-white text-[10px] font-bold px-1.5 py-0.5">{unreadTickets}</span>
                )}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-safe">
        <Outlet />
      </main>
    </div>
  );
}
