import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarClock, Info, X } from 'lucide-react';

/**
 * The time window every admin tracking page shows — Activity, API calls,
 * Crashes, Ads — and the pieces to pick and chart it. Matches
 * ftb_be/server/timeRange.ts: rolling 1 h / 12 h / 24 h, whole days (7, 30,
 * 90, 365, in the server's day), "all time" for one ad, or a custom start and
 * end date and time. Kept in the address bar (?range=24h, or ?from=…&to=…),
 * so a reload or a shared link shows the same window.
 */

export type Preset = '1h' | '12h' | '24h' | '7d' | '30d' | '90d' | '365d' | 'all';
export type RangeValue = { preset: Preset } | { preset: 'custom'; from: string; to: string };
export type Step = '5m' | '1h' | '1d';
export type Resolution = 'exact' | 'daily' | 'partial';
/** The window as the server describes it in every report. */
export interface ServerRange { preset: string; from: string; to: string; step: Step; bars?: number; /** The timezone day bars follow (the server's day). */ tz?: string }

export const PRESET_LABEL: Record<Preset, string> = {
  '1h': '1 hour', '12h': '12 hours', '24h': '24 hours', '7d': '7 days', '30d': '30 days', '90d': '90 days', '365d': '12 months', all: 'All time',
};
export const ACTIVITY_PRESETS: Preset[] = ['1h', '12h', '24h', '7d', '30d', '90d'];
export const AD_PRESETS: Preset[] = ['1h', '12h', '24h', '7d', '30d', '90d', '365d'];

const ROLLING: Preset[] = ['1h', '12h', '24h'];
/** Rolling windows (the last N hours) move with the clock, so pages refresh them every minute. */
export const isRolling = (v: RangeValue) => ROLLING.includes(v.preset as Preset);

/** The query string the server's reports take. */
export function rangeQuery(v: RangeValue): string {
  return v.preset === 'custom'
    ? `from=${encodeURIComponent(v.from)}&to=${encodeURIComponent(v.to)}`
    : `range=${v.preset}`;
}

/** The window from the address bar (or the default), and a setter that writes it back. */
export function useRange(fallback: Preset, allowed: Preset[]): [RangeValue, (v: RangeValue) => void] {
  const [params, setParams] = useSearchParams();
  const from = params.get('from');
  const to = params.get('to');
  const preset = params.get('range') as Preset | null;
  const value: RangeValue = useMemo(() => {
    if (from && to && Number.isFinite(Date.parse(from)) && Number.isFinite(Date.parse(to))) return { preset: 'custom', from, to };
    return { preset: preset && allowed.includes(preset) ? preset : fallback };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, preset, fallback, allowed.join(',')]);
  const set = (v: RangeValue) => {
    const next = new URLSearchParams(params);
    next.delete('range'); next.delete('from'); next.delete('to');
    if (v.preset === 'custom') { next.set('from', v.from); next.set('to', v.to); }
    else if (v.preset !== fallback) next.set('range', v.preset);
    setParams(next, { replace: true });
  };
  return [value, set];
}

/** Ticks every minute while a rolling window is shown, so its numbers follow the clock. */
export function useMinuteTick(active: boolean): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, [active]);
  return tick;
}

// ── Formatting ──────────────────────────────────────────────────────────────

const STEP_MS: Record<Step, number> = { '5m': 300_000, '1h': 3_600_000, '1d': 86_400_000 };
const time = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
// Day bars are the server's days, so they are named in its timezone (tz); times are shown in the viewer's own.
const day = (d: Date, tz?: string) => d.toLocaleDateString([], { day: 'numeric', month: 'short', timeZone: tz });
const dayLong = (d: Date, tz?: string) => d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: tz });
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** "14 Nov, 14:40 – 15:40", "8 – 14 Nov", … for a window. */
export function windowText(r: ServerRange): string {
  const a = new Date(r.from);
  const b = new Date(r.to);
  if (r.step === '1d') {
    const first = day(a, r.tz);
    const last = day(new Date(b.getTime() - 1), r.tz);
    return first === last ? dayLong(a, r.tz) : `${first} – ${last}`;
  }
  return sameDay(a, b) ? `${day(a)}, ${time(a)} – ${time(b)}` : `${day(a)}, ${time(a)} – ${day(b)}, ${time(b)}`;
}

export const stepText = (s: Step) => (s === '5m' ? '5-minute' : s === '1h' ? 'hourly' : 'daily');
export const perStepText = (s: Step) => (s === '5m' ? 'per 5 min' : s === '1h' ? 'per hour' : 'per day');

/** A bar's full label: "Fri 14 Nov" or "14 Nov, 14:40 – 14:45". */
export function barText(t: string, step: Step, tz?: string): string {
  const a = new Date(t);
  if (step === '1d') return dayLong(a, tz);
  return `${day(a)}, ${time(a)} – ${time(new Date(a.getTime() + STEP_MS[step]))}`;
}

/** The short label under the chart: a time, or the date where the day changes (the window's own dates are in its title). */
function tickText(t: string, step: Step, prev: string | null, tz?: string): string {
  const a = new Date(t);
  if (step === '1d') return day(a, tz);
  return prev && !sameDay(a, new Date(prev)) ? day(a) : time(a);
}

/** The element's width, kept up to date (for spacing chart labels). */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

// datetime-local wants local time without seconds or zone.
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// ── The picker ──────────────────────────────────────────────────────────────

/**
 * Preset buttons plus "Custom", which opens a start / end date-and-time panel.
 * `current` (the window the last report covered) pre-fills the custom panel.
 */
export function RangePicker({ value, onChange, presets, current }: {
  value: RangeValue;
  onChange: (v: RangeValue) => void;
  presets: Preset[];
  current?: ServerRange | null;
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  const openCustom = () => {
    const end = value.preset === 'custom' ? value.to : current?.to ?? new Date().toISOString();
    const start = value.preset === 'custom' ? value.from : current?.from ?? new Date(Date.now() - 86_400_000).toISOString();
    setFrom(toLocalInput(start));
    setTo(toLocalInput(end));
    setProblem(null);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !panel.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);

  const apply = () => {
    const a = new Date(from).getTime();
    const b = new Date(to).getTime();
    if (!Number.isFinite(a) || !Number.isFinite(b)) return setProblem('Enter a start and an end.');
    if (a >= b) return setProblem('The start must be before the end.');
    if (b - a < 5 * 60_000) return setProblem('Choose at least 5 minutes.');
    if (a > Date.now()) return setProblem('The start is in the future.');
    onChange({ preset: 'custom', from: new Date(a).toISOString(), to: new Date(Math.min(b, Date.now())).toISOString() });
    setOpen(false);
  };

  const btn = (active: boolean) =>
    `text-sm px-3 py-1.5 rounded-lg whitespace-nowrap ${active ? 'bg-brand-400/15 text-brand-300 ring-1 ring-brand-400/40' : 'text-white/50 hover:text-white hover:bg-white/5'}`;
  const custom = value.preset === 'custom';
  const nowLocal = toLocalInput(new Date().toISOString());

  return (
    <div className="relative" ref={panel}>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Time window">
        {presets.map((p) => (
          <button key={p} type="button" onClick={() => onChange({ preset: p })} className={btn(value.preset === p)} aria-pressed={value.preset === p}>
            {PRESET_LABEL[p]}
          </button>
        ))}
        <button type="button" onClick={() => (open ? setOpen(false) : openCustom())} className={`${btn(custom || open)} flex items-center gap-1.5`}
          aria-expanded={open} aria-haspopup="dialog">
          <CalendarClock size={14} /> {custom ? windowText({ preset: 'custom', from: value.from, to: value.to, step: Date.parse(value.to) - Date.parse(value.from) > 3 * 86_400_000 ? '1d' : '1h' }) : 'Custom'}
        </button>
      </div>

      {open && (
        <div role="dialog" aria-label="Custom time window"
          className="absolute right-0 z-30 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-white/10 bg-pitch-900/98 p-4 shadow-2xl backdrop-blur">
          <div className="flex items-center justify-between mb-3">
            <p className="font-bold text-sm">Custom window</p>
            <button type="button" onClick={() => setOpen(false)} className="p-1 rounded text-white/40 hover:text-white" aria-label="Close"><X size={16} /></button>
          </div>
          <label className="block text-xs text-white/50 mb-1" htmlFor="range-from">From</label>
          <input id="range-from" type="datetime-local" className="input w-full mb-3" value={from} max={nowLocal} onChange={(e) => setFrom(e.target.value)} />
          <label className="block text-xs text-white/50 mb-1" htmlFor="range-to">To</label>
          <input id="range-to" type="datetime-local" className="input w-full" value={to} max={nowLocal} onChange={(e) => setTo(e.target.value)} />
          <div className="flex flex-wrap gap-1.5 mt-3">
            {[['Last 30 min', 30], ['Last 3 h', 180], ['Last 6 h', 360], ['Last 48 h', 2880]].map(([label, mins]) => (
              <button key={label} type="button" className="text-xs px-2 py-1 rounded-md bg-white/5 text-white/60 hover:text-white"
                onClick={() => { setFrom(toLocalInput(new Date(Date.now() - Number(mins) * 60_000).toISOString())); setTo(nowLocal); setProblem(null); }}>
                {label}
              </button>
            ))}
          </div>
          {problem && <p className="text-xs text-red-300 mt-2" role="alert">{problem}</p>}
          <p className="text-[11px] text-white/35 mt-2">Your local time. Up to 3 hours shows 5-minute bars, up to 3 days hourly bars, longer daily bars.</p>
          <div className="flex justify-end gap-2 mt-3">
            <button type="button" onClick={() => setOpen(false)} className="btn-ghost text-sm px-3 py-1.5">Cancel</button>
            <button type="button" onClick={apply} className="btn-primary text-sm px-3 py-1.5">Show</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Notes ───────────────────────────────────────────────────────────────────

/** Says when a window's numbers are not the exact 5-minute ones, and why. */
export function ResolutionNote({ resolution, detailSince, what = 'these numbers' }: {
  resolution: Resolution | null | undefined;
  detailSince: string | null | undefined;
  what?: string;
}) {
  if (!resolution || resolution === 'exact') return null;
  const since = detailSince ? `${dayLong(new Date(detailSince))}, ${time(new Date(detailSince))}` : null;
  return (
    <p className="mb-4 flex items-start gap-2 rounded-lg border border-sky-400/20 bg-sky-400/6 px-3 py-2 text-xs text-sky-100/80">
      <Info size={14} className="mt-0.5 shrink-0 text-sky-300" />
      <span>
        {resolution === 'daily'
          ? <>This window starts before detailed (5-minute) tracking {since ? <>began on <b>{since}</b></> : 'began'}, so {what} come from the daily totals. Unique visitors are then added up per day.</>
          : since
            ? <>Detailed tracking began on <b>{since}</b>; bars before that are empty.</>
            : <>Detailed tracking has just started; bars for earlier times stay empty.</>}
      </span>
    </p>
  );
}

// ── The chart ───────────────────────────────────────────────────────────────

export interface ChartPart<T> { label: string; cls: string; value: (d: T) => number }

/**
 * One bar per step of the window; `parts` stack from the bottom. Hover or
 * focus a bar for its full time and values; "Show as table" lists them all.
 */
export function TimeChart<T extends { t: string }>({ title, series, step, tz, parts, extra, height = 'h-36' }: {
  title: string;
  series: T[];
  step: Step;
  /** The server's day timezone (range.tz), for day bars. */
  tz?: string;
  parts: ChartPart<T>[];
  /** More lines for a bar's tooltip and table row. */
  extra?: { label: string; value: (d: T) => string }[];
  height?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [plot, width] = useWidth<HTMLDivElement>();
  const totals = series.map((d) => parts.reduce((n, p) => n + p.value(d), 0));
  const max = Math.max(1, ...totals);
  const peak = Math.max(0, ...totals);
  // One label per ~72 px, so they never run into each other on any screen.
  const labelEvery = Math.max(1, Math.ceil(series.length / Math.max(2, Math.floor(width / 72))));
  const ticks = series.map((_, i) => i).filter((i) => i % labelEvery === 0);
  const h = hover === null ? null : series[hover];
  const fmt = (n: number) => n.toLocaleString();

  return (
    <div className="card p-5 hover:border-white/5 min-w-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/50 mb-3">
        <h3 className="font-bold text-sm text-white flex-1 min-w-40">{title}</h3>
        {parts.length > 1 && parts.map((p) => (
          <span key={p.label} className="flex items-center gap-1.5"><span className={`w-2.5 h-2.5 rounded-sm ${p.cls}`} /> {p.label}</span>
        ))}
        <span className="tabular-nums text-white/35">peak {fmt(peak)}</span>
      </div>
      <div className="relative" ref={plot}>
        <div className={`flex items-end ${height} border-b border-white/10`} style={{ gap: series.length > 60 ? 1 : 2 }} onMouseLeave={() => setHover(null)}>
          {series.map((d, i) => (
            <div key={d.t} className="flex-1 h-full flex flex-col-reverse min-w-0.5 cursor-default outline-none focus-visible:ring-1 focus-visible:ring-brand-400"
              tabIndex={0} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
              aria-label={`${barText(d.t, step, tz)}: ${parts.map((p) => `${fmt(p.value(d))} ${p.label}`).join(', ')}`}>
              {parts.map((p, j) => {
                const v = p.value(d);
                return v > 0 ? (
                  <div key={p.label} className={`${p.cls} ${j === parts.length - 1 || parts.slice(j + 1).every((q) => !q.value(d)) ? 'rounded-t-sm' : ''} ${hover === i ? 'brightness-125' : ''}`}
                    style={{ height: `${Math.max(1.5, (v / max) * 100)}%` }} />
                ) : null;
              })}
            </div>
          ))}
        </div>
        {h && hover !== null && (
          <div className="absolute -top-2 z-10 pointer-events-none whitespace-nowrap rounded-lg border border-white/10 bg-pitch-900/95 px-3 py-2 text-xs shadow-xl"
            style={{ left: `${((hover + 0.5) / series.length) * 100}%`, transform: `translate(${hover > series.length / 2 ? '-100%' : '0'}, -100%)` }}>
            <p className="font-bold text-white/90">{barText(h.t, step, tz)}</p>
            {parts.map((p) => <p key={p.label} className="text-white/70 tabular-nums">{fmt(p.value(h))} {p.label}</p>)}
            {extra?.map((x) => <p key={x.label} className="text-white/55 tabular-nums">{x.label}: {x.value(h)}</p>)}
          </div>
        )}
        <div className="relative h-4 mt-1.5 text-[10px] text-white/35 tabular-nums overflow-hidden" aria-hidden="true">
          {ticks.map((i, k) => (
            <span key={series[i].t} className="absolute top-0 whitespace-nowrap"
              style={{ left: `${(i / series.length) * 100}%`, transform: k === 0 ? 'none' : 'translateX(-25%)' }}>
              {tickText(series[i].t, step, k > 0 ? series[ticks[k - 1]].t : null, tz)}
            </span>
          ))}
        </div>
      </div>
      <details className="mt-3 text-xs text-white/50">
        <summary className="cursor-pointer hover:text-white/80">Show as table</summary>
        <div className="max-h-72 overflow-auto mt-2">
          <table className="w-full tabular-nums">
            <thead><tr className="text-white/35 text-left">
              <th className="font-semibold py-1">{step === '1d' ? 'Day' : 'Time'}</th>
              {parts.map((p) => <th key={p.label} className="font-semibold text-right">{p.label}</th>)}
              {extra?.map((x) => <th key={x.label} className="font-semibold text-right">{x.label}</th>)}
            </tr></thead>
            <tbody>
              {[...series].reverse().map((d) => (
                <tr key={d.t} className="border-t border-white/5">
                  <td className="py-1 pr-3">{barText(d.t, step, tz)}</td>
                  {parts.map((p) => <td key={p.label} className="text-right">{fmt(p.value(d))}</td>)}
                  {extra?.map((x) => <td key={x.label} className="text-right">{x.value(d)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
