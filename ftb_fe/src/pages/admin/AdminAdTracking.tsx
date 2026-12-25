import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowDownRight, ArrowLeft, ArrowUpRight, CalendarClock, Download, ExternalLink, Eye, Minus, MousePointerClick,
  Pause, Percent, Play, Smartphone, Monitor, TrendingUp,
} from 'lucide-react';
import { api } from '../../lib/client.js';
import { useToast } from '../../components/Toast.js';
import { Skeleton } from '../../components/Skeleton.js';
import { count, downloadTrackingCsv, percent, FORMATS, type AdTracking, type AdminAd } from '../../lib/adsAdmin.js';
import { Badge, EmptyState, useReadOnly } from './ui.js';
import { AdChart, BreakdownTable, DEVICE_LABEL, PRIORITY_LABEL, STATUS_LABEL, STATUS_TONE, StoredBanner, shortDate } from './AdminAds.js';
import { AD_PRESETS, RangePicker, ResolutionNote, barText, perStepText, rangeQuery, stepText, useRange, windowText, type Preset } from './timeRange.js';

/**
 * Admin → Ads → one ad: everything tracked for a single campaign — the
 * chosen window (1 h … 12 months, all time, or a custom date and time) bar by
 * bar against the same length of time before it, its whole-life totals, its
 * busiest bar, and where and on which device it was seen.
 * Data: GET /api/admin/ads/:id/tracking (counts per 5 minutes and per day, no viewer identified).
 */

const TRACK_PRESETS: Preset[] = [...AD_PRESETS, 'all'];

const longDate = (day: string | null) =>
  day ? new Date(`${day}T00:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

/** Change against the previous period: "+12%", "−3%", "new", or nothing to compare. */
function Delta({ now, before, points = false }: { now: number; before: number; points?: boolean }) {
  if (points) {
    const diff = (now - before) * 100;
    if (!before && !now) return null;
    if (Math.abs(diff) < 0.005) return <span className="text-xs text-white/40 flex items-center gap-0.5"><Minus size={12} /> same</span>;
    const up = diff > 0;
    return (
      <span className={`text-xs font-semibold flex items-center gap-0.5 ${up ? 'text-green-400' : 'text-red-300'}`}>
        {up ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />} {up ? '+' : '−'}{Math.abs(diff).toFixed(2)} pts
      </span>
    );
  }
  if (!before) return now ? <span className="text-xs font-semibold text-brand-300">new</span> : null;
  const change = (now - before) / before;
  if (Math.abs(change) < 0.005) return <span className="text-xs text-white/40 flex items-center gap-0.5"><Minus size={12} /> same</span>;
  const up = change > 0;
  return (
    <span className={`text-xs font-semibold flex items-center gap-0.5 ${up ? 'text-green-400' : 'text-red-300'}`}>
      {up ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />} {up ? '+' : '−'}{Math.abs(change * 100).toFixed(0)}%
    </span>
  );
}

function Kpi({ icon: Icon, label, value, delta, hint }: {
  icon: React.ComponentType<{ size?: number }>; label: string; value: string; delta?: React.ReactNode; hint?: string;
}) {
  return (
    <div className="card p-5 hover:border-white/5">
      <div className="flex items-center gap-2 text-white/40 text-xs font-semibold uppercase tracking-wide mb-2"><Icon size={14} /> {label}</div>
      <div className="flex items-baseline gap-2 flex-wrap">
        <p className="text-2xl sm:text-3xl font-black tabular-nums">{value}</p>
        {delta}
      </div>
      {hint && <p className="text-xs text-white/40 mt-1">{hint}</p>}
    </div>
  );
}

/** Website vs app share of the period's impressions, with each one's clicks and CTR. */
function DeviceSplit({ rows }: { rows: AdTracking['by_platform'] }) {
  const total = rows.reduce((t, r) => t + r.impressions, 0);
  return (
    <div className="card p-5 hover:border-white/5">
      <h3 className="font-bold text-sm mb-4">Website vs app</h3>
      {!total ? <p className="text-sm text-white/35">No impressions in this period.</p> : (
        <>
          <div className="flex h-2.5 rounded-full overflow-hidden bg-white/10 mb-4">
            {rows.map((r) => r.impressions > 0 && (
              <div key={r.platform} className={r.platform === 'web' ? 'bg-brand-500' : 'bg-goal-lime'} style={{ width: `${(r.impressions / total) * 100}%` }} />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {rows.map((r) => (
              <div key={r.platform} className="rounded-lg bg-white/[0.03] p-3">
                <p className="text-xs text-white/45 flex items-center gap-1.5 mb-1">
                  <span className={`w-2 h-2 rounded-full ${r.platform === 'web' ? 'bg-brand-500' : 'bg-goal-lime'}`} />
                  {r.platform === 'web' ? <><Monitor size={12} /> Website</> : <><Smartphone size={12} /> App</>}
                </p>
                <p className="text-lg font-black tabular-nums">{count(r.impressions)} <span className="text-xs font-semibold text-white/40">{total ? Math.round((r.impressions / total) * 100) : 0}%</span></p>
                <p className="text-xs text-white/45 tabular-nums">{count(r.clicks)} clicks · {percent(r.ctr)} CTR</p>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Each placement split by device — where the ad really performs. */
function PlacementMatrix({ rows }: { rows: AdTracking['by_placement'] }) {
  return (
    <div className="card hover:border-white/5 overflow-x-auto">
      <h3 className="font-bold text-sm px-5 pt-4 pb-2">Placements by device</h3>
      {rows.length === 0 ? <p className="text-sm text-white/35 px-5 pb-5">No impressions in this period.</p> : (
        <table className="w-full text-sm tabular-nums min-w-[640px]">
          <thead>
            <tr className="text-[11px] uppercase tracking-wide text-white/35 text-left">
              <th className="font-semibold px-5 py-2">Placement</th>
              <th className="font-semibold px-3 py-2 text-right">Website views</th>
              <th className="font-semibold px-3 py-2 text-right">Website clicks</th>
              <th className="font-semibold px-3 py-2 text-right">App views</th>
              <th className="font-semibold px-3 py-2 text-right">App clicks</th>
              <th className="font-semibold px-5 py-2 text-right">CTR</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.placement} className="border-t border-white/5">
                <td className="px-5 py-2.5">{r.label}</td>
                <td className="px-3 py-2.5 text-right">{count(r.web.impressions)}</td>
                <td className="px-3 py-2.5 text-right">{count(r.web.clicks)}</td>
                <td className="px-3 py-2.5 text-right">{count(r.app.impressions)}</td>
                <td className="px-3 py-2.5 text-right">{count(r.app.clicks)}</td>
                <td className="px-5 py-2.5 text-right font-semibold">{percent(r.ctr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default function AdminAdTracking() {
  const { id = '' } = useParams();
  const toast = useToast();
  const readOnly = useReadOnly();
  const [range, setRange] = useRange('30d', TRACK_PRESETS);
  const query = rangeQuery(range);
  const [data, setData] = useState<AdTracking | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.get<AdTracking>(`/admin/ads/${encodeURIComponent(id)}/tracking?${query}`)
      .then((d) => { setData(d); setMissing(false); })
      .catch((err) => { if (err?.status === 404) setMissing(true); else toast.error(err); });
  }, [id, query, toast]);

  useEffect(() => { setData(null); load(); }, [load]);
  // Counts arrive continuously; refresh every minute while the page is open.
  useEffect(() => {
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  const toggle = async () => {
    if (!data) return;
    setBusy(true);
    try {
      await api.patch<AdminAd>(`/admin/ads/${data.ad.id}/status`, { active: !data.ad.active });
      toast.success(data.ad.active ? 'Campaign paused' : 'Campaign activated');
      load();
    } catch (err) { toast.error(err); } finally { setBusy(false); }
  };

  const exportCsv = async () => {
    if (!data) return;
    try { await downloadTrackingCsv(data.ad.id, query); } catch (err) { toast.error(err); }
  };

  if (missing) {
    return (
      <EmptyState title="Ad not found">
        It may have been deleted. <Link to="/admin/ads" className="text-brand-300 hover:underline">Back to campaigns</Link>
      </EmptyState>
    );
  }
  if (!data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-36 rounded-xl" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }

  const { ad, totals, previous, lifetime } = data;
  const f = ad.format ? FORMATS[ad.format] : null;
  const step = data.range.step;
  const prevLabel = previous ? `vs ${windowText({ ...previous, preset: '', step })}` : 'nothing earlier to compare with';

  return (
    <div>
      <Link to="/admin/ads" className="inline-flex items-center gap-1 text-sm text-white/40 hover:text-brand-300 mb-4">
        <ArrowLeft size={14} /> All campaigns
      </Link>

      {/* The campaign */}
      <section className="card p-5 sm:p-6 mb-6 hover:border-white/5">
        <div className="flex flex-col md:flex-row gap-5">
          <div className="md:w-64 shrink-0">
            <div className="overflow-hidden rounded-md ring-1 ring-white/10 bg-white/5"
              style={{ aspectRatio: f ? `${f.width} / ${f.height}` : '6 / 1', maxWidth: f ? Math.round((140 * f.width) / f.height) : undefined }}>
              <StoredBanner ad={ad} className="w-full h-full" />
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-extrabold truncate">{ad.title}</h1>
              <Badge tone={STATUS_TONE[ad.status]}>{STATUS_LABEL[ad.status]}</Badge>
              {f && <Badge>{f.label} {f.width}×{f.height}</Badge>}
              <Badge>{DEVICE_LABEL[ad.platform]}</Badge>
              {ad.priority !== 'normal' && <Badge tone={ad.priority === 'max' ? 'red' : 'amber'}>{PRIORITY_LABEL[ad.priority]} priority</Badge>}
            </div>
            <p className="text-sm text-white/55 mt-1">
              {ad.advertiser ?? 'No advertiser'} · #{ad.id}
              {ad.click_url && (
                <a href={ad.click_url} target="_blank" rel="noopener noreferrer" className="ml-2 text-white/35 hover:text-brand-300 inline-flex items-center gap-1">
                  <ExternalLink size={12} /> {(() => { try { return new URL(ad.click_url).host; } catch { return ad.click_url; } })()}
                </a>
              )}
            </p>
            <p className="text-xs text-white/40 mt-2 flex items-center gap-1.5">
              <CalendarClock size={13} /> {shortDate(ad.starts_at)} → {shortDate(ad.ends_at) ?? 'no end date'}
            </p>
            {ad.issues.map((issue) => (
              <p key={issue} className="text-xs text-amber-300 mt-1.5 flex items-center gap-1.5"><AlertTriangle size={13} /> {issue}</p>
            ))}
          </div>
          <div className="flex md:flex-col gap-2 shrink-0">
            {!readOnly && <button onClick={toggle} disabled={busy} className="btn-ghost text-sm px-3.5 py-2 flex items-center gap-1.5">
              {ad.active ? <><Pause size={15} /> Pause</> : <><Play size={15} /> Activate</>}
            </button>}
            <button onClick={exportCsv} className="btn-ghost text-sm px-3.5 py-2 flex items-center gap-1.5">
              <Download size={15} /> Export CSV
            </button>
          </div>
        </div>

        {/* Whole life of the campaign */}
        <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-6 pt-5 border-t border-white/5 text-sm">
          {([
            ['Lifetime views', count(lifetime.impressions)],
            ['Lifetime clicks', count(lifetime.clicks)],
            ['Lifetime CTR', percent(lifetime.ctr)],
            ['First seen', longDate(lifetime.first_day)],
            ['Last seen', longDate(lifetime.last_day)],
            ['Days shown', count(lifetime.active_days)],
          ] as [string, string][]).map(([k, v]) => (
            <div key={k}><dt className="text-[11px] uppercase tracking-wide text-white/35">{k}</dt><dd className="font-bold tabular-nums mt-0.5">{v}</dd></div>
          ))}
        </dl>
      </section>

      {/* Window */}
      <div className="flex flex-wrap items-start gap-3 mb-4">
        <RangePicker value={range} onChange={setRange} presets={TRACK_PRESETS} current={data.range} />
        <span className="text-xs text-white/35 ml-auto pt-2">{windowText(data.range)} · {data.range.bars} {stepText(step)} {data.range.bars === 1 ? 'bar' : 'bars'}</span>
      </div>
      <ResolutionNote resolution={data.resolution} detailSince={data.detail_since} what="these counts" />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Kpi icon={Eye} label="Impressions" value={count(totals.impressions)} hint={prevLabel}
          delta={previous && <Delta now={totals.impressions} before={previous.impressions} />} />
        <Kpi icon={MousePointerClick} label="Clicks" value={count(totals.clicks)} hint={prevLabel}
          delta={previous && <Delta now={totals.clicks} before={previous.clicks} />} />
        <Kpi icon={Percent} label="CTR" value={percent(totals.ctr)} hint={previous ? `was ${percent(previous.ctr)}` : prevLabel}
          delta={previous && <Delta now={totals.ctr} before={previous.ctr} points />} />
        <Kpi icon={TrendingUp} label={`Average ${perStepText(step)}`} value={count(Math.round(totals.per_bar))}
          hint={data.best ? `busiest: ${count(data.best.impressions)} · ${barText(data.best.t, step, data.range.tz)}` : 'no impressions yet'} />
      </div>

      {totals.impressions === 0 && (
        <p className="mb-6 rounded-lg border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-white/55">
          No impressions in this window.{' '}
          {ad.status !== 'running' ? `The campaign is ${STATUS_LABEL[ad.status].toLowerCase()}.` : ad.issues.length ? 'See the warnings above.' : 'It is running — views appear as soon as someone sees it.'}
        </p>
      )}

      <div className="space-y-4">
        <AdChart series={data.series} step={step} tz={data.range.tz} />
        <div className="grid lg:grid-cols-2 gap-4">
          <DeviceSplit rows={data.by_platform} />
          <BreakdownTable title="Placements" rows={data.by_placement.map((r) => ({ key: r.placement, label: r.label, impressions: r.impressions, clicks: r.clicks, ctr: r.ctr }))} />
        </div>
        <PlacementMatrix rows={data.by_placement} />
        <p className="text-[11px] text-white/35">
          Counted per 5 minutes (kept for the detailed period) and per day (kept for good). A view counts when the ad is shown; bots are ignored, and one address seeing it in the same slot counts once per 30 seconds (clicks once per 10 seconds). No viewer is identified.
        </p>
      </div>
    </div>
  );
}
