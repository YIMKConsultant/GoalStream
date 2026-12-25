import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Radio, Tv, Globe, Users, MonitorPlay, CalendarDays, CheckCircle2, PlayCircle,
  Trophy, Shield, ShieldCheck, UserX, UserPlus, Crown, Wifi, WifiOff, AppWindow, Smartphone, Monitor,
} from 'lucide-react';
import { api } from '../../lib/client.js';
import { useToast } from '../../components/Toast.js';
import LeagueBadge from '../../components/LeagueBadge.js';
import { Skeleton } from '../../components/Skeleton.js';
import { Badge, EmptyState, Section, Stat, timeAgo } from './ui.js';
import { useCan } from '../../lib/permissions.js';

interface Presence {
  online: number;
  watching: number;
  tabs: number;
  /** Visitors using the GoalStream mobile app / the website (older servers omit these). */
  mobile?: number;
  mobile_watching?: number;
  web?: number;
  countries: { country: string; code: string; viewers: number }[];
  window_seconds: number;
}

interface Stats {
  accounts: { users: number; admins: number; superusers: number; disabled: number; newThisWeek: number; activeToday?: number };
  limits?: { guest: number; user: number; superuser: number };
  watch_today?: { role: string; opened: number; viewers: number }[];
  presence: Presence;
  feed: {
    connected: boolean;
    updated_at: string | null;
    upstream_error: string | null;
    /** The API plan's request counters; null fields before the first response. */
    quota?: { limit: number | null; remaining: number | null; resetAt: string | null };
    matches: number;
    live: number;
    upcoming: number;
    finished: number;
    with_streams: number;
    leagues: number;
    teams: number;
  };
  top_leagues: { id: string; name: string; country: string; logo: string; liveMatches: number; upcomingMatches: number; totalMatches: number }[];
}

interface Visitor {
  ip: string;
  country: string;
  country_code: string;
  tabs: number;
  page: string;
  watching: boolean;
  client?: 'web' | 'mobile' | 'both';
  seconds_since_seen: number;
  session_seconds: number;
}

const POLL_MS = 15_000;   // presence numbers go stale fast

function duration(s: number) {
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

/** "in 16h 20m" for a future time; "now" once it has passed. */
function untilText(iso: string) {
  const s = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  return s <= 0 ? 'now' : `in ${duration(s)}`;
}

export default function AdminOverview() {
  const toast = useToast();
  const [stats, setStats] = useState<Stats | null>(null);
  const [visitors, setVisitors] = useState<Visitor[]>([]);
  const [failed, setFailed] = useState(false);
  // The visitor list (with IPs) is part of Activity tracking; the counts are for every admin.
  const seesVisitors = useCan()('activity');

  useEffect(() => {
    let first = true;
    const load = () => Promise.all([
      api.get<Stats>('/admin/stats'),
      seesVisitors ? api.get<{ visitors: Visitor[] }>('/admin/presence') : Promise.resolve({ visitors: [] as Visitor[] }),
    ])
      .then(([s, p]) => { setStats(s); setVisitors(p.visitors); setFailed(false); })
      .catch((err) => {
        setFailed(true);
        // Only report the first failure; this polls, and a server that stays
        // down would otherwise stack a toast every 15 seconds.
        if (first) toast.error(err);
        first = false;
      });
    void load();
    const id = setInterval(load, POLL_MS);
    return () => clearInterval(id);
  }, [toast, seesVisitors]);

  if (!stats) {
    return failed ? (
      <EmptyState title="Could not load the dashboard">The server did not answer. Retrying every 15 seconds.</EmptyState>
    ) : (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}
      </div>
    );
  }

  const p = stats.presence;
  const f = stats.feed;

  return (
    <div>
      <Section title="Right now" description={`Visitors seen in the last ${p.window_seconds}s or with the site open.`}>
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          <Stat icon={Radio} label="Online" value={p.online} hint="distinct visitors" />
          <Stat icon={Tv} label="Watching" value={p.watching} hint="on a match page" />
          <Stat icon={AppWindow} label="Open tabs" value={p.tabs} />
          <Stat icon={Globe} label="Countries" value={p.countries.length} />
          <Stat icon={Smartphone} label="Mobile app" value={p.mobile ?? 0} hint={`${p.mobile_watching ?? 0} watching in the app`} />
          <Stat icon={Monitor} label="Website" value={p.web ?? 0} hint="browser visitors" />
        </div>

        {p.countries.length > 0 && (
          <div className="card p-5 mt-4 hover:border-white/5">
            <h3 className="font-bold mb-3 text-sm">Viewers by country</h3>
            <div className="space-y-2">
              {p.countries.map((c) => (
                <div key={c.code + c.country} className="flex items-center gap-3">
                  <span className="w-28 sm:w-44 shrink-0 text-sm text-white/70 truncate">
                    {c.country} <span className="text-white/30">({c.code})</span>
                  </span>
                  <div className="flex-1 h-2 rounded-full bg-white/5 overflow-hidden">
                    <div className="h-full bg-brand-400" style={{ width: `${Math.round((c.viewers / Math.max(p.online, 1)) * 100)}%` }} />
                  </div>
                  <span className="w-8 text-right text-sm font-bold tabular-nums">{c.viewers}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {visitors.length > 0 && (
          <div className="card mt-4 overflow-x-auto hover:border-white/5">
            <table className="w-full text-sm min-w-[640px]">
              <thead className="text-white/40 text-xs uppercase tracking-wide">
                <tr className="border-b border-white/10">
                  <th className="text-left font-semibold px-4 py-3">Visitor</th>
                  <th className="text-left font-semibold px-4 py-3">Country</th>
                  <th className="text-left font-semibold px-4 py-3">Page</th>
                  <th className="text-right font-semibold px-4 py-3">Tabs</th>
                  <th className="text-right font-semibold px-4 py-3">Session</th>
                </tr>
              </thead>
              <tbody>
                {visitors.slice(0, 50).map((v) => (
                  <tr key={v.ip} className="border-b border-white/5 last:border-0">
                    <td className="px-4 py-2.5 font-mono text-xs text-white/70">{v.ip}</td>
                    <td className="px-4 py-2.5 text-white/60">{v.country}</td>
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-2 min-w-0">
                        {v.client && v.client !== 'web' && <Badge tone="brand"><Smartphone size={11} /> {v.client === 'both' ? 'app + web' : 'app'}</Badge>}
                        {v.watching && <Badge tone="red"><Tv size={11} /> watching</Badge>}
                        <span className="text-white/50 truncate max-w-[240px]">{v.page}</span>
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-white/60">{v.tabs || (v.seconds_since_seen ? `${v.seconds_since_seen}s ago` : '—')}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-white/60">{duration(v.session_seconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section
        title="Live feed"
        description="The fixtures and streams provider — the source of every fixture on the site."
        actions={
          !f.connected ? <Badge tone="amber"><WifiOff size={12} /> No API key</Badge>
            : f.upstream_error ? <Badge tone="amber"><Wifi size={12} /> Serving cache</Badge>
            : <Badge tone="green"><Wifi size={12} /> Connected</Badge>
        }
      >
        {(f.upstream_error || !f.connected) && (
          <div className="mb-4 rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm text-amber-200/90">
            {!f.connected ? 'No API key is set, so no fixtures can load.' : f.upstream_error}
            {' '}<Link to="/admin/settings" className="underline hover:text-white">Change the API key</Link>
            {f.updated_at && <span className="text-amber-200/60"> — last good update {timeAgo(f.updated_at)}.</span>}
          </div>
        )}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Stat icon={MonitorPlay} label="Live" value={f.live} tone={f.live ? 'live' : undefined} hint="in play or half time" />
          <Stat icon={CalendarDays} label="Upcoming" value={f.upcoming} />
          <Stat icon={CheckCircle2} label="Finished" value={f.finished} />
          <Stat icon={PlayCircle} label="With streams" value={f.with_streams} hint={`of ${f.matches} fixtures`} />
          <Stat icon={Trophy} label="Leagues" value={f.leagues} />
          <Stat icon={Shield} label="Teams" value={f.teams} />
          <Stat icon={Radio} label="Fixtures" value={f.matches} />
          <Stat icon={Wifi} label="Updated" value={<span className="text-xl sm:text-2xl">{timeAgo(f.updated_at)}</span>} />
        </div>

        {f.quota?.remaining != null && (
          <p className={`mt-3 text-sm ${f.quota.limit && f.quota.remaining / f.quota.limit < 0.1 ? 'text-amber-300' : 'text-white/50'}`}>
            API plan: <b className="text-white/80 tabular-nums">{f.quota.remaining}</b>
            {f.quota.limit != null && <> of {f.quota.limit}</>} requests left
            {f.quota.resetAt && <>, resets {untilText(f.quota.resetAt)}</>}.
            {f.quota.limit != null && f.quota.limit < 1000 && (
              <span className="block text-white/35 text-xs mt-1">
                A small plan can't keep live scores current — about 3,000 requests a day are needed to refresh every minute.
              </span>
            )}
          </p>
        )}

        {stats.top_leagues.length > 0 && (
          <div className="card mt-4 hover:border-white/5">
            <h3 className="font-bold text-sm px-5 pt-4 pb-2">Busiest competitions</h3>
            <ul>
              {stats.top_leagues.map((l) => (
                <li key={l.id} className="border-t border-white/5">
                  <Link to={`/league/${encodeURIComponent(l.id)}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-white/[0.03] transition-colors">
                    <LeagueBadge logo={l.logo} country={l.country} size="sm" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold truncate">{l.name}</span>
                      <span className="block text-xs text-white/40 truncate">{l.country}</span>
                    </span>
                    {l.liveMatches > 0 && <Badge tone="red">{l.liveMatches} live</Badge>}
                    <span className="text-xs text-white/45 tabular-nums w-24 text-right">{l.upcomingMatches} upcoming</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>

      <Section
        title="Accounts"
        actions={<Link to="/admin/users" className="btn-ghost text-sm px-3.5 py-1.5">Manage users</Link>}
      >
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          <Stat icon={Users} label="Accounts" value={stats.accounts.users} hint={`${stats.accounts.activeToday ?? 0} active in the last 24 h`} />
          <Stat icon={Crown} label="Superusers" value={stats.accounts.superusers} hint="paid plan" />
          <Stat icon={ShieldCheck} label="Admins" value={stats.accounts.admins} />
          <Stat icon={UserPlus} label="New" value={stats.accounts.newThisWeek} hint="in the last 7 days" />
          <Stat icon={UserX} label="Disabled" value={stats.accounts.disabled} tone={stats.accounts.disabled ? 'warn' : undefined} />
        </div>
      </Section>

      {stats.limits && (
        <Section
          title="Watching today"
          description="Matches opened today against each role's daily limit."
          actions={<Link to="/admin/limits" className="btn-ghost text-sm px-3.5 py-1.5">Change limits</Link>}
        >
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {(['guest', 'user', 'superuser', 'admin'] as const).map((role) => {
              const row = stats.watch_today?.find((r) => r.role === role);
              const limit = role === 'admin' ? -1 : stats.limits![role];
              return (
                <Stat
                  key={role}
                  icon={role === 'guest' ? Globe : role === 'admin' ? ShieldCheck : role === 'superuser' ? Crown : Users}
                  label={role === 'guest' ? 'Guests' : role === 'user' ? 'Users' : role === 'superuser' ? 'Superusers' : 'Admins'}
                  value={row?.opened ?? 0}
                  hint={`${row?.viewers ?? 0} ${role === 'guest' ? 'IPs' : 'accounts'} · limit ${limit === -1 ? 'unlimited' : limit === 0 ? 'blocked' : `${limit}/day`}`}
                />
              );
            })}
          </div>
        </Section>
      )}
    </div>
  );
}
