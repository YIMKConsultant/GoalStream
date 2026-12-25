import React, { useEffect, useState } from 'react';
import { BarChart3, Clock, Lock, Monitor, PlayCircle, Smartphone, UserPlus, Users } from 'lucide-react';
import { api } from '../../lib/client.js';
import { useToast } from '../../components/Toast.js';
import { Skeleton } from '../../components/Skeleton.js';
import { Badge, EmptyState, Section, Stat, timeAgo } from './ui.js';
import AdminApiCalls from './AdminApiCalls.js';
import AdminCrashes from './AdminCrashes.js';
import AdminSecurity from './AdminSecurity.js';
import {
  ACTIVITY_PRESETS, RangePicker, ResolutionNote, TimeChart, isRolling, perStepText, rangeQuery, stepText, useMinuteTick, useRange, windowText,
  type Resolution, type ServerRange,
} from './timeRange.js';

/**
 * Admin → Activity. One time window (1 h, 12 h, 24 h, 7 / 30 / 90 days or a
 * custom date and time, see timeRange.tsx) drives every section on the page:
 * activity, API calls and crashes. Data: GET /api/admin/analytics.
 */

interface Bar {
  t: string;
  visitors_web: number;
  visitors_mobile: number;
  signed_in_users: number;
  peak_online: number;
  new_users: number;
  matches_opened: number;
  watch_sessions: number;
  watch_minutes: number;
  limit_hits: number;
}

interface Analytics {
  range: ServerRange;
  retention_days: number;
  resolution: { visitors: Resolution; events: Resolution };
  detail_since: string | null;
  series: Bar[];
  totals: Omit<Bar, 't'>;
  top_matches: { match_id: string; label: string | null; league: string | null; viewers: number }[];
  limit_hits: { type: 'guest' | 'user'; user_id: number | null; username: string | null; role: string; ip: string | null; hits: number; last_at: string | null }[];
}

interface AuditRow {
  id: number;
  actor: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  target_username: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

const minutes = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} m`);

function describe(a: AuditRow): string {
  const d = a.details ?? {};
  const parts = Object.entries(d).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v === null ? 'default' : String(v)}`);
  return parts.join(' · ');
}

export default function AdminActivity() {
  const toast = useToast();
  const [range, setRange] = useRange('30d', ACTIVITY_PRESETS);
  const tick = useMinuteTick(isRolling(range));
  const [data, setData] = useState<Analytics | null>(null);
  const [audit, setAudit] = useState<AuditRow[] | null>(null);
  const query = rangeQuery(range);

  // A new window shows a skeleton; the minute refresh of a rolling one updates in place.
  useEffect(() => { setData(null); }, [query]);
  useEffect(() => {
    api.get<Analytics>(`/admin/analytics?${query}`).then(setData).catch((err) => toast.error(err));
  }, [query, tick, toast]);
  useEffect(() => { api.get<AuditRow[]>('/admin/audit?limit=100').then(setAudit).catch(() => setAudit([])); }, []);

  const t = data?.totals;
  const daily = data?.resolution.visitors === 'daily';
  const visitorHint = daily ? 'daily uniques, added up' : 'unique in this window';

  return (
    <div>
      <Section
        title="Activity"
        description={data
          ? `${windowText(data.range)} · ${stepText(data.range.step)} bars · detailed activity is kept ${data.retention_days} days, daily totals for good`
          : 'Loading…'}
        actions={<RangePicker value={range} onChange={setRange} presets={ACTIVITY_PRESETS} current={data?.range} />}
      >
        {!data || !t ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
        ) : (
          <>
            <ResolutionNote resolution={data.resolution.visitors} detailSince={data.detail_since} what="visitors and the peak online" />
            {data.resolution.events !== 'exact' && (
              <ResolutionNote resolution={data.resolution.events} detailSince={null}
                what={`matches opened, viewing and new accounts (detailed events are kept ${data.retention_days} days)`} />
            )}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-4">
              <Stat icon={Monitor} label="Website visitors" value={t.visitors_web.toLocaleString()} hint={visitorHint} />
              <Stat icon={Smartphone} label="App visitors" value={t.visitors_mobile.toLocaleString()} hint={visitorHint} />
              <Stat icon={UserPlus} label="New accounts" value={t.new_users.toLocaleString()} hint={`${t.signed_in_users.toLocaleString()} signed-in ${t.signed_in_users === 1 ? 'person' : 'people'} active`} />
              <Stat icon={Users} label="Peak online" value={t.peak_online.toLocaleString()} hint="most at once" />
              <Stat icon={PlayCircle} label="Matches opened" value={t.matches_opened.toLocaleString()} hint="daily-limit slots used" />
              <Stat icon={BarChart3} label="Viewing sessions" value={t.watch_sessions.toLocaleString()} />
              <Stat icon={Clock} label="Watch time" value={minutes(t.watch_minutes)} />
              <Stat icon={Lock} label="Limit reached" value={t.limit_hits.toLocaleString()} tone={t.limit_hits ? 'warn' : undefined} hint="refused plays" />
            </div>

            {data.series.length === 0 ? (
              <EmptyState icon={BarChart3} title="No history yet">Activity is recorded every minute while the server runs.</EmptyState>
            ) : (
              <div className="grid lg:grid-cols-2 gap-4">
                <TimeChart
                  title={`Unique visitors ${perStepText(data.range.step)}`}
                  series={data.series}
                  step={data.range.step}
                  tz={data.range.tz}
                  parts={[
                    { label: 'website', cls: 'bg-brand-400', value: (b) => b.visitors_web },
                    { label: 'app', cls: 'bg-goal-lime', value: (b) => b.visitors_mobile },
                  ]}
                  extra={[{ label: 'peak online', value: (b) => b.peak_online.toLocaleString() }, { label: 'signed in', value: (b) => b.signed_in_users.toLocaleString() }]}
                />
                <TimeChart
                  title={`Matches opened ${perStepText(data.range.step)}`}
                  series={data.series}
                  step={data.range.step}
                  tz={data.range.tz}
                  parts={[
                    { label: 'opened', cls: 'bg-sky-400', value: (b) => b.matches_opened },
                    { label: 'refused (limit)', cls: 'bg-amber-400', value: (b) => b.limit_hits },
                  ]}
                  extra={[{ label: 'sessions', value: (b) => b.watch_sessions.toLocaleString() }, { label: 'watch time', value: (b) => minutes(b.watch_minutes) }, { label: 'new accounts', value: (b) => b.new_users.toLocaleString() }]}
                />
              </div>
            )}

            <div className="grid lg:grid-cols-2 gap-4 mt-4">
              <div className="card hover:border-white/5">
                <h3 className="font-bold text-sm px-5 pt-4 pb-2">Most watched matches</h3>
                {data.top_matches.length === 0 ? <p className="px-5 pb-4 text-sm text-white/35">Nothing watched in this window.</p> : (
                  <ul>
                    {data.top_matches.map((m) => (
                      <li key={m.match_id} className="border-t border-white/5 flex items-center gap-3 px-5 py-2.5">
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm font-semibold truncate">{m.label ?? m.match_id}</span>
                          <span className="block text-xs text-white/40 truncate">{m.league}</span>
                        </span>
                        <span className="text-sm font-bold tabular-nums">{m.viewers}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="card hover:border-white/5">
                <h3 className="font-bold text-sm px-5 pt-4 pb-1">Hitting the limit most</h3>
                <p className="px-5 pb-2 text-xs text-white/40">The people most likely to want a paid plan.</p>
                {data.limit_hits.length === 0 ? <p className="px-5 pb-4 text-sm text-white/35">Nobody reached a limit in this window.</p> : (
                  <ul>
                    {data.limit_hits.map((h, i) => (
                      <li key={i} className="border-t border-white/5 flex items-center gap-3 px-5 py-2.5">
                        <span className="flex-1 min-w-0 text-sm truncate">
                          {h.type === 'guest' ? <><Badge>guest</Badge> <span className="font-mono text-xs text-white/60">{h.ip}</span></> : <><Badge tone="brand">{h.role}</Badge> <b>{h.username ?? `#${h.user_id}`}</b></>}
                        </span>
                        <span className="text-xs text-white/35">{timeAgo(h.last_at)}</span>
                        <span className="text-sm font-bold tabular-nums w-8 text-right">{h.hits}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </>
        )}
      </Section>

      {/* Same window as the activity above. */}
      <AdminApiCalls range={range} tick={tick} />

      <AdminCrashes range={range} tick={tick} />

      <AdminSecurity tick={tick} />

      <Section title="Admin log" description="Every change made in this console or with the Workbench helpers.">
        {!audit ? <Skeleton className="h-40 rounded-xl" /> : audit.length === 0 ? (
          <EmptyState title="No admin actions yet" />
        ) : (
          <div className="card overflow-x-auto hover:border-white/5">
            <table className="w-full text-sm min-w-[700px]">
              <thead className="text-white/40 text-xs uppercase tracking-wide">
                <tr className="border-b border-white/10">
                  <th className="text-left font-semibold px-4 py-3">When</th>
                  <th className="text-left font-semibold px-4 py-3">Who</th>
                  <th className="text-left font-semibold px-4 py-3">Action</th>
                  <th className="text-left font-semibold px-4 py-3">Target</th>
                  <th className="text-left font-semibold px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((a) => (
                  <tr key={a.id} className="border-b border-white/5 last:border-0 align-top">
                    <td className="px-4 py-2.5 text-xs text-white/50 whitespace-nowrap">{timeAgo(a.created_at)}</td>
                    <td className="px-4 py-2.5 text-white/70">{a.actor ?? '—'}</td>
                    <td className="px-4 py-2.5"><Badge tone={a.action.startsWith('user.delete') || a.action === 'app.version_deleted' ? 'red' : a.action.startsWith('settings') || a.action === 'app.version_rolled_back' ? 'amber' : a.action.startsWith('app.') ? 'brand' : 'neutral'}>{a.action}</Badge></td>
                    <td className="px-4 py-2.5 text-white/60">{a.target_username ?? (a.target_id ? `${a.target_type} #${a.target_id}` : '—')}</td>
                    <td className="px-4 py-2.5 text-xs text-white/45 max-w-[360px] break-words">{describe(a)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}
