import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, Gauge } from 'lucide-react';
import { api } from '../../lib/client.js';
import { useToast } from '../../components/Toast.js';
import { Skeleton } from '../../components/Skeleton.js';
import { Badge, EmptyState, Section, Stat } from './ui.js';
import { ResolutionNote, TimeChart, perStepText, rangeQuery, windowText, type RangeValue, type Resolution, type ServerRange } from './timeRange.js';

/**
 * Activity → API calls, for the window chosen at the top of the page. Two
 * counters, kept per 5-minute step and per day by the server
 * (server/db/apiCalls.ts):
 *
 *   RapidAPI calls  what this server asked the data provider for — the
 *                   requests that spend the plan
 *   API requests    what the website and the app asked this server for
 *
 * Counts reach the database once a minute, so the newest bar can trail by up
 * to a minute. The plan's own counters (what is left, when it resets) come
 * from the provider's last answer.
 */

interface CallBar {
  t: string;
  upstream: number;
  upstream_errors: number;
  incoming_web: number;
  incoming_mobile: number;
  incoming_errors: number;
}

interface Endpoint { source: 'upstream' | 'incoming'; endpoint: string; calls: number; errors: number; today: number }

interface ApiCalls {
  range: ServerRange;
  retention_days: number;
  resolution: Resolution;
  detail_since: string | null;
  series: CallBar[];
  totals: Omit<CallBar, 't'>;
  today: { day: string; upstream: number; incoming_web: number; incoming_mobile: number };
  endpoints: Endpoint[];
  quota: { limit: number | null; remaining: number | null; resetAt: string | null } | null;
  /** When the server calls RapidAPI (ftb_be/server/rapidApi.ts); null on an older API. */
  schedule?: {
    fetchEnabled: boolean;
    viewers: number;
    liveActive: boolean;
    fullEverySeconds: number;
    liveEverySeconds: number;
    nextFullAt: string | null;
    retryAt: string | null;
  } | null;
}

const every = (s: number) => (s % 60 === 0 ? `${s / 60} min` : `${s} s`);
const fmt = (n: number) => n.toLocaleString();

function untilText(iso: string): string {
  const mins = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60000));
  return mins < 60 ? `in ${mins} min` : `in ${Math.floor(mins / 60)} h ${mins % 60} m`;
}

function EndpointTable({ rows }: { rows: Endpoint[] }) {
  if (!rows.length) return <p className="px-5 pb-4 text-sm text-white/35">No calls in this window.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm min-w-[460px]">
        <thead className="text-white/40 text-xs uppercase tracking-wide">
          <tr className="border-y border-white/5">
            <th className="text-left font-semibold px-5 py-2">Endpoint</th>
            <th className="text-right font-semibold px-3 py-2">In window</th>
            <th className="text-right font-semibold px-3 py-2">Today</th>
            <th className="text-right font-semibold px-5 py-2">Errors</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.endpoint} className="border-b border-white/5 last:border-0">
              <td className="px-5 py-2 font-mono text-xs text-white/75 break-all">{r.endpoint}</td>
              <td className="px-3 py-2 text-right tabular-nums font-bold">{fmt(r.calls)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{fmt(r.today)}</td>
              <td className={`px-5 py-2 text-right tabular-nums ${r.errors ? 'text-amber-300' : 'text-white/35'}`}>{fmt(r.errors)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AdminApiCalls({ range, tick = 0 }: { range: RangeValue; tick?: number }) {
  const toast = useToast();
  const [data, setData] = useState<ApiCalls | null>(null);
  const query = rangeQuery(range);

  useEffect(() => { setData(null); }, [query]);
  useEffect(() => {
    api.get<ApiCalls>(`/admin/api-calls?${query}`).then(setData).catch((err) => toast.error(err));
  }, [query, tick, toast]);

  const t = data?.totals;
  const errors = t ? t.upstream_errors + t.incoming_errors : 0;
  const q = data?.quota;
  const empty = !!data && data.series.every((b) => !b.upstream && !b.incoming_web && !b.incoming_mobile);

  return (
    <Section
      title="API calls"
      description={data
        ? `${windowText(data.range)} · RapidAPI calls spend the data plan; API requests are what the website and app ask this server for. Kept ${data.retention_days} days, updated every minute.`
        : undefined}
    >
      {!data || !t ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
      ) : (
        <>
          <ResolutionNote resolution={data.resolution} detailSince={data.detail_since} what="the call counts" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-4">
            <Stat icon={ArrowUpFromLine} label="RapidAPI calls" value={fmt(t.upstream)} hint={`in this window · ${fmt(data.today.upstream)} today`} />
            <Stat
              icon={Gauge}
              label="Plan left"
              value={q?.remaining != null ? fmt(q.remaining) : '—'}
              hint={q?.remaining != null
                ? `${q.limit != null ? `of ${fmt(q.limit)}` : ''}${q.resetAt ? ` · resets ${untilText(q.resetAt)}` : ''}`.trim()
                : 'known after the next call'}
              tone={q?.remaining != null && q.limit && q.remaining / q.limit < 0.1 ? 'warn' : undefined}
            />
            <Stat icon={ArrowDownToLine} label="API requests" value={fmt(t.incoming_web + t.incoming_mobile)} hint={`${fmt(t.incoming_web)} website · ${fmt(t.incoming_mobile)} app`} />
            <Stat icon={AlertTriangle} label="Failed calls" value={fmt(errors)} hint="RapidAPI errors + server 5xx" tone={errors ? 'warn' : undefined} />
          </div>

          {data.schedule && (
            <div className={`mb-4 rounded-xl border px-4 py-3 text-sm ${data.schedule.fetchEnabled ? 'border-white/10 bg-white/[0.03] text-white/70' : 'border-amber-400/30 bg-amber-400/10 text-amber-200'}`}>
              {!data.schedule.fetchEnabled ? (
                <p><b className="text-amber-100">RapidAPI is switched off on this server</b> (RAPIDAPI_FETCH=false): the site shows the last saved fixtures.</p>
              ) : (
                <>
                  <p>
                    <b className="text-white">Full fixture list</b> every {every(data.schedule.fullEverySeconds)}
                    {data.schedule.nextFullAt && <> · next {untilText(data.schedule.nextFullAt)}</>}
                    {' · '}
                    <b className="text-white">Live scores</b> every {every(data.schedule.liveEverySeconds)} —{' '}
                    {data.schedule.liveActive
                      ? <span className="text-goal-lime">on now ({fmt(data.schedule.viewers)} viewer{data.schedule.viewers === 1 ? '' : 's'}, games live)</span>
                      : data.schedule.viewers > 0
                        ? 'paused (no game live or about to kick off)'
                        : 'paused (nobody on the site)'}
                  </p>
                  {data.schedule.retryAt && (
                    <p className="mt-1 text-amber-300">The last refresh failed; next try {untilText(data.schedule.retryAt)}. Visitors see the last saved scores.</p>
                  )}
                  <p className="mt-1 text-white/45">Visitors and the app never call RapidAPI themselves, so more users do not mean more calls.</p>
                </>
              )}
            </div>
          )}

          {empty ? (
            <EmptyState icon={ArrowUpFromLine} title="No calls in this window">Counts reach the database once a minute; try a longer window.</EmptyState>
          ) : (
            <div className="grid lg:grid-cols-2 gap-4">
              <TimeChart title={`RapidAPI calls ${perStepText(data.range.step)}`} series={data.series} step={data.range.step} tz={data.range.tz}
                parts={[{ label: 'RapidAPI', cls: 'bg-goal-lime', value: (b) => b.upstream }]}
                extra={[{ label: 'errors', value: (b) => fmt(b.upstream_errors) }]} />
              <TimeChart title={`API requests ${perStepText(data.range.step)}`} series={data.series} step={data.range.step} tz={data.range.tz}
                parts={[
                  { label: 'website', cls: 'bg-brand-400', value: (b) => b.incoming_web },
                  { label: 'app', cls: 'bg-goal-blue', value: (b) => b.incoming_mobile },
                ]}
                extra={[{ label: 'server errors', value: (b) => fmt(b.incoming_errors) }]} />
            </div>
          )}

          <div className="grid lg:grid-cols-2 gap-4 mt-4">
            <div className="card hover:border-white/5">
              <h3 className="font-bold text-sm px-5 pt-4 pb-1 flex items-center gap-2">RapidAPI calls by endpoint <Badge tone="brand">upstream</Badge></h3>
              <p className="px-5 pb-2 text-xs text-white/40"><span className="font-mono">?status=live</span> is the live-score refresh; <span className="font-mono">?status=key-test</span> is Settings → Test key.</p>
              <EndpointTable rows={data.endpoints.filter((e) => e.source === 'upstream')} />
            </div>
            <div className="card hover:border-white/5">
              <h3 className="font-bold text-sm px-5 pt-4 pb-1 flex items-center gap-2">API requests by endpoint <Badge>incoming</Badge></h3>
              <p className="px-5 pb-2 text-xs text-white/40">Busiest first. Stream relay segments count one each.</p>
              <EndpointTable rows={data.endpoints.filter((e) => e.source === 'incoming')} />
            </div>
          </div>
        </>
      )}
    </Section>
  );
}
