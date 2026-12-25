import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, BarChart3, CalendarClock, CheckCircle2, ExternalLink, ImagePlus, Megaphone, MousePointerClick,
  Pause, Pencil, Percent, Play, Plus, Search, Settings, Trash2, Eye,
} from 'lucide-react';
import { api } from '../../lib/client.js';
import type { AdFormat, Placement } from '../../lib/ads.js';
import {
  FORMATS, bannerObjectUrl, count, percent, uploadBanner,
  type AdReport, type AdStatus, type AdminAd, type AdminAdList, type AdminPlacement, type Device, type Priority, type UploadedBanner,
} from '../../lib/adsAdmin.js';
import { useToast } from '../../components/Toast.js';
import { Skeleton } from '../../components/Skeleton.js';
import { Badge, EmptyState, Modal, Section, Stat, Toggle, useReadOnly } from './ui.js';
import { AD_PRESETS, RangePicker, ResolutionNote, TimeChart, isRolling, perStepText, rangeQuery, useMinuteTick, useRange, windowText, type Step } from './timeRange.js';

/**
 * /admin/ads — FTB's own ad inventory: campaigns sold directly to
 * advertisers, their banners, schedules and placements, and how each one
 * performs. Everything is served by our backend; there is no ad network.
 *
 * The global on/off switch and the per-placement switches live on
 * /admin/settings with the other settings.
 */

export const STATUS_TONE: Record<AdStatus, 'green' | 'brand' | 'neutral' | 'red'> = {
  running: 'green', scheduled: 'brand', inactive: 'neutral', expired: 'red',
};
export const STATUS_LABEL: Record<AdStatus, string> = {
  running: 'Running', scheduled: 'Scheduled', inactive: 'Paused', expired: 'Ended',
};
export const DEVICE_LABEL: Record<Device, string> = { web: 'Website', app: 'App', both: 'Website + app' };
export const PRIORITY_LABEL: Record<Priority, string> = { normal: 'Normal', high: 'High', max: 'Max' };

const pad = (n: number) => String(n).padStart(2, '0');
/** ISO → the value a datetime-local input shows (this computer's time zone). */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
export const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null;

// ── Banner image ────────────────────────────────────────────────────────────

/** An admin-only banner, fetched with the sign-in token. */
export function StoredBanner({ ad, className = '' }: { ad: Pick<AdminAd, 'media_url' | 'title'>; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url: string | null = null;
    let alive = true;
    setFailed(false);
    bannerObjectUrl(ad.media_url)
      .then((u) => { url = u; if (alive) setSrc(u); else URL.revokeObjectURL(u); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [ad.media_url]);
  if (failed) return <div className={`flex items-center justify-center bg-red-500/10 text-red-300 text-[11px] ${className}`}>file missing</div>;
  if (!src) return <Skeleton className={className} />;
  return <img src={src} alt={ad.title} className={`object-cover ${className}`} draggable={false} />;
}

/** How the banner will look in its slot on the site — real size, scaled down on small screens. */
function SlotPreview({ format, src, title, advertiser, clickUrl }: {
  format: AdFormat; src: string | null; title: string; advertiser: string; clickUrl: string;
}) {
  const f = FORMATS[format];
  return (
    <div className="rounded-xl border border-white/10 bg-pitch-900 p-4">
      <p className="text-[11px] font-bold uppercase tracking-wide text-white/35 mb-3 flex items-center gap-1.5">
        <Eye size={13} /> Preview · {f.label} {f.width}×{f.height}
      </p>
      <div className="mx-auto w-full" style={{ maxWidth: f.width }}>
        <div className="relative overflow-hidden rounded-lg bg-white/5 ring-1 ring-white/10" style={{ aspectRatio: `${f.width} / ${f.height}` }}>
          {src
            ? <img src={src} alt={title} className="block w-full h-full object-cover" draggable={false} />
            : <div className="w-full h-full flex items-center justify-center text-xs text-white/30">Upload a banner to preview it</div>}
          <span className="absolute top-1 left-1 rounded bg-black/60 px-1 py-px text-[9px] font-bold uppercase tracking-wider text-white/90 leading-tight">Ad</span>
        </div>
      </div>
      {(title || advertiser || clickUrl) && (
        <p className="mt-2 text-xs text-white/40 break-all">
          {[advertiser, title].filter(Boolean).join(': ')}
          {clickUrl && <> · opens <span className="text-white/60">{clickUrl}</span></>}
        </p>
      )}
    </div>
  );
}

// ── Editor ──────────────────────────────────────────────────────────────────

interface Form {
  title: string;
  advertiser: string;
  description: string;
  click_url: string;
  format: AdFormat;
  placements: Placement[];
  platform: Device;
  priority: Priority;
  starts_at: string;
  ends_at: string;
  active: boolean;
}

function blankForm(): Form {
  const start = new Date();
  start.setSeconds(0, 0);
  const end = new Date(start.getTime() + 30 * 86_400_000);
  return {
    title: '', advertiser: '', description: '', click_url: '', format: 'banner', placements: [], platform: 'both',
    priority: 'normal', starts_at: toLocalInput(start.toISOString()), ends_at: toLocalInput(end.toISOString()), active: true,
  };
}

function formOf(ad: AdminAd): Form {
  return {
    title: ad.title, advertiser: ad.advertiser ?? '', description: ad.description ?? '', click_url: ad.click_url ?? '',
    format: ad.format ?? 'banner', placements: ad.placements, platform: ad.platform, priority: ad.priority,
    starts_at: toLocalInput(ad.starts_at), ends_at: toLocalInput(ad.ends_at), active: ad.active,
  };
}

function AdEditor({ open, ad, placements, maxUploadMb, onClose, onSaved }: {
  open: boolean;
  ad: AdminAd | null;
  placements: AdminPlacement[];
  maxUploadMb: number;
  onClose: () => void;
  onSaved: (ad: AdminAd, created: boolean) => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState<Form>(blankForm);
  const [upload, setUpload] = useState<UploadedBanner | null>(null);
  const [localSrc, setLocalSrc] = useState<string | null>(null);
  const [storedSrc, setStoredSrc] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Reset on every open.
  useEffect(() => {
    if (!open) return;
    setForm(ad ? formOf(ad) : blankForm());
    setUpload(null);
    setLocalSrc(null);
    setError(null);
  }, [open, ad]);

  // The saved banner, for the preview while editing.
  useEffect(() => {
    if (!open || !ad) { setStoredSrc(null); return; }
    let url: string | null = null;
    let alive = true;
    bannerObjectUrl(ad.media_url).then((u) => { url = u; if (alive) setStoredSrc(u); else URL.revokeObjectURL(u); }).catch(() => setStoredSrc(null));
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [open, ad]);

  useEffect(() => () => { if (localSrc) URL.revokeObjectURL(localSrc); }, [localSrc]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const slots = placements.filter((p) => p.format === form.format);
  const f = FORMATS[form.format];

  const chooseFormat = (format: AdFormat) => setForm((cur) => ({
    ...cur, format, placements: cur.format === format ? cur.placements : [],
  }));

  const togglePlacement = (id: Placement) => setForm((cur) => ({
    ...cur, placements: cur.placements.includes(id) ? cur.placements.filter((p) => p !== id) : [...cur.placements, id],
  }));

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (file.size > maxUploadMb * 1048576) { setError(`The image is larger than the ${maxUploadMb} MB limit`); return; }
    setUploading(true);
    try {
      const result = await uploadBanner(file);
      setUpload(result);
      setLocalSrc(URL.createObjectURL(file));
      // A fresh campaign takes the size its image fits.
      if (!result.fits.includes(form.format) && result.fits.length) chooseFormat(result.fits[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // What the preview shows: a new upload, otherwise the saved banner.
  const width = upload?.width ?? ad?.width ?? null;
  const height = upload?.height ?? ad?.height ?? null;
  const previewSrc = localSrc ?? storedSrc;
  const fits = width && height ? (upload ? upload.fits.includes(form.format) : (ad?.format === form.format && !ad.issues.some((i) => /does not fit/.test(i)))) : false;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    const body = {
      title: form.title,
      advertiser: form.advertiser,
      description: form.description,
      click_url: form.click_url.trim(),
      placements: form.placements,
      platform: form.platform,
      priority: form.priority,
      starts_at: fromLocalInput(form.starts_at),
      ends_at: fromLocalInput(form.ends_at),
      active: form.active,
      ...(upload ? { upload_id: upload.upload_id } : {}),
    };
    try {
      const saved = ad ? await api.put<AdminAd>(`/admin/ads/${ad.id}`, body) : await api.post<AdminAd>('/admin/ads', body);
      onSaved(saved, !ad);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={ad ? `Edit “${ad.title}”` : 'New campaign'}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
          <button type="submit" form="ad-form" disabled={saving || uploading} className="btn-solid">
            {saving ? 'Saving…' : ad ? 'Save changes' : form.active ? 'Create campaign' : 'Save as paused'}
          </button>
        </>
      }
    >
      <form id="ad-form" onSubmit={submit} className="space-y-5">
        {/* Size + banner */}
        <fieldset>
          <legend className="label">Ad size</legend>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(Object.keys(FORMATS) as AdFormat[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => chooseFormat(k)}
                aria-pressed={form.format === k}
                className={`rounded-lg border px-2 py-2 text-left transition-colors ${form.format === k
                  ? 'border-brand-400/60 bg-brand-400/10 text-white' : 'border-white/10 text-white/60 hover:border-white/25'}`}
              >
                <span className="block text-sm font-bold">{FORMATS[k].label}</span>
                <span className="block text-[11px] text-white/45 tabular-nums">{FORMATS[k].width}×{FORMATS[k].height}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <div>
          <span className="label">Banner image</span>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} className="btn-ghost flex items-center gap-2 text-sm">
              <ImagePlus size={16} /> {uploading ? 'Uploading…' : previewSrc ? 'Replace image' : 'Upload image'}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              className="sr-only"
              onChange={(e) => void pickFile(e.target.files?.[0])}
            />
            {width && height && (
              <span className={`text-xs flex items-center gap-1.5 ${fits ? 'text-green-300' : 'text-amber-300'}`}>
                {fits ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
                {width}×{height}{upload && ` · ${Math.round(upload.file_size / 1024)} KB`}
                {!fits && ` — needs ${f.width}×${f.height} or larger in the same shape`}
              </span>
            )}
          </div>
          <p className="text-xs text-white/35 mt-1.5">
            PNG, JPEG, GIF or WebP up to {maxUploadMb} MB. Use {f.width}×{f.height}, or {f.width * 2}×{f.height * 2} for sharp phone screens.
          </p>
        </div>

        <SlotPreview format={form.format} src={previewSrc} title={form.title} advertiser={form.advertiser} clickUrl={form.click_url.trim()} />

        {/* Placements */}
        <fieldset>
          <legend className="label">Placements ({f.label.toLowerCase()} slots)</legend>
          <div className="space-y-1.5">
            {slots.map((p) => (
              <label key={p.id} className="flex items-start gap-2.5 rounded-lg border border-white/8 px-3 py-2 cursor-pointer hover:border-white/20">
                <input type="checkbox" className="mt-1 accent-cyan-400" checked={form.placements.includes(p.id)} onChange={() => togglePlacement(p.id)} />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-white/85">{p.label}</span>
                  <span className="block text-xs text-white/40">
                    {p.where}
                    {!p.enabled && <span className="text-amber-300"> · switched off in Settings</span>}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {/* Campaign */}
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="ad-title" className="label">Title</label>
            <input id="ad-title" className="input" required maxLength={100} value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Weekend promo" />
          </div>
          <div>
            <label htmlFor="ad-advertiser" className="label">Advertiser</label>
            <input id="ad-advertiser" className="input" required maxLength={100} value={form.advertiser} onChange={(e) => set('advertiser', e.target.value)} placeholder="Business name" />
          </div>
        </div>
        <div>
          <label htmlFor="ad-url" className="label">Destination URL</label>
          <input id="ad-url" className="input" type="url" required maxLength={2000} value={form.click_url} spellCheck={false}
            onChange={(e) => set('click_url', e.target.value)} placeholder="https://advertiser.example.com/offer" />
          <p className="text-xs text-white/35 mt-1.5">Opens in a new tab. Clicks are counted by our server on the way.</p>
        </div>
        <div>
          <label htmlFor="ad-desc" className="label">Notes <span className="text-white/30 font-normal">(optional, never shown to visitors)</span></label>
          <textarea id="ad-desc" className="input min-h-[70px] text-sm" maxLength={1000} value={form.description}
            onChange={(e) => set('description', e.target.value)} placeholder="Invoice #, contact, agreed price…" />
        </div>

        <fieldset>
          <legend className="label">Show on</legend>
          <div className="grid grid-cols-3 gap-2">
            {(['both', 'web', 'app'] as Device[]).map((d) => (
              <button key={d} type="button" aria-pressed={form.platform === d} onClick={() => set('platform', d)}
                className={`rounded-lg border px-2 py-2 text-sm font-semibold transition-colors ${form.platform === d
                  ? 'border-brand-400/60 bg-brand-400/10 text-white' : 'border-white/10 text-white/60 hover:border-white/25'}`}>
                {DEVICE_LABEL[d]}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="ad-start" className="label">Starts</label>
            <input id="ad-start" type="datetime-local" className="input text-sm" required value={form.starts_at} onChange={(e) => set('starts_at', e.target.value)} />
          </div>
          <div>
            <label htmlFor="ad-end" className="label">Ends <span className="text-white/30 font-normal">(optional)</span></label>
            <input id="ad-end" type="datetime-local" className="input text-sm" value={form.ends_at} min={form.starts_at} onChange={(e) => set('ends_at', e.target.value)} />
          </div>
          <div>
            <label htmlFor="ad-priority" className="label">Priority</label>
            <select id="ad-priority" className="input text-sm" value={form.priority} onChange={(e) => set('priority', e.target.value as Priority)}>
              {(['normal', 'high', 'max'] as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
            </select>
          </div>
        </div>
        <p className="text-xs text-white/35 -mt-2">
          Times are in this computer’s time zone. When several campaigns share a slot, it switches between them at random
          every 20 seconds in a shuffled order; a High campaign gets twice the turns of a Normal one, a Max one four times.
        </p>

        <Toggle checked={form.active} onChange={(v) => set('active', v)} label="Active"
          hint={form.active ? 'Shows between its start and end dates.' : 'Paused — never shown until you activate it.'} />

        {error && (
          <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200 flex gap-2">
            <AlertTriangle size={16} className="shrink-0 mt-0.5" /> {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

// ── Campaign list ───────────────────────────────────────────────────────────

/** onEdit / onToggle / onDelete are left out for view-only admins, and their buttons with them. */
function CampaignRow({ ad, placements, onEdit, onToggle, onDelete, onStats }: {
  ad: AdminAd;
  placements: AdminPlacement[];
  onEdit?: () => void;
  onToggle?: () => void;
  onDelete?: () => void;
  onStats: () => void;
}) {
  const f = ad.format ? FORMATS[ad.format] : null;
  const labels = ad.placements.map((id) => placements.find((p) => p.id === id)?.label ?? id);
  return (
    <li className="card p-4 hover:border-white/10">
      <div className="flex flex-col md:flex-row gap-4">
        <div className="md:w-56 shrink-0">
          {/* At most ~110px tall, so a rectangle does not dwarf its row. */}
          <div className="overflow-hidden rounded-md ring-1 ring-white/10 bg-white/5"
            style={{ aspectRatio: f ? `${f.width} / ${f.height}` : '6 / 1', maxWidth: f ? Math.round((110 * f.width) / f.height) : undefined }}>
            <StoredBanner ad={ad} className="w-full h-full" />
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-bold truncate"><Link to={`/admin/ads/${ad.id}`} className="hover:text-brand-300">{ad.title}</Link></h3>
            <Badge tone={STATUS_TONE[ad.status]}>{STATUS_LABEL[ad.status]}</Badge>
            {f && <Badge>{f.label} {f.width}×{f.height}</Badge>}
            <Badge>{DEVICE_LABEL[ad.platform]}</Badge>
            {ad.priority !== 'normal' && <Badge tone={ad.priority === 'max' ? 'red' : 'amber'}>{PRIORITY_LABEL[ad.priority]} priority</Badge>}
          </div>
          <p className="text-sm text-white/55 mt-0.5 truncate">
            {ad.advertiser}
            {ad.click_url && (
              <a href={ad.click_url} target="_blank" rel="noopener noreferrer" className="ml-2 text-white/35 hover:text-brand-300 inline-flex items-center gap-1">
                <ExternalLink size={12} /> {(() => { try { return new URL(ad.click_url).host; } catch { return ad.click_url; } })()}
              </a>
            )}
          </p>
          <p className="text-xs text-white/40 mt-1.5 flex items-center gap-1.5">
            <CalendarClock size={13} className="shrink-0" />
            {shortDate(ad.starts_at)} → {shortDate(ad.ends_at) ?? 'no end date'}
          </p>
          <p className="text-xs text-white/40 mt-1">{labels.join(' · ')}</p>
          {ad.issues.map((issue) => (
            <p key={issue} className="text-xs text-amber-300 mt-1.5 flex items-center gap-1.5"><AlertTriangle size={13} /> {issue}</p>
          ))}
        </div>

        <div className="flex md:flex-col items-start md:items-end justify-between gap-3 shrink-0">
          <dl className="flex gap-4 text-right tabular-nums">
            <div><dt className="text-[10px] uppercase tracking-wide text-white/35">Views</dt><dd className="font-bold">{count(ad.impressions)}</dd></div>
            <div><dt className="text-[10px] uppercase tracking-wide text-white/35">Clicks</dt><dd className="font-bold">{count(ad.clicks)}</dd></div>
            <div><dt className="text-[10px] uppercase tracking-wide text-white/35">CTR</dt><dd className="font-bold">{percent(ad.ctr)}</dd></div>
          </dl>
          <div className="flex gap-1">
            {onToggle && (
              <button onClick={onToggle} title={ad.active ? 'Pause' : 'Activate'} aria-label={ad.active ? `Pause ${ad.title}` : `Activate ${ad.title}`}
                className={`p-2 rounded-lg transition-colors ${ad.active ? 'text-green-300 hover:bg-white/5' : 'text-white/40 hover:text-green-300 hover:bg-white/5'}`}>
                {ad.active ? <Pause size={17} /> : <Play size={17} />}
              </button>
            )}
            <button onClick={onStats} title="Tracking" aria-label={`Tracking for ${ad.title}`} className="p-2 rounded-lg text-white/40 hover:text-brand-300 hover:bg-white/5">
              <BarChart3 size={17} />
            </button>
            {onEdit && (
              <button onClick={onEdit} title="Edit" aria-label={`Edit ${ad.title}`} className="p-2 rounded-lg text-white/40 hover:text-brand-300 hover:bg-white/5">
                <Pencil size={17} />
              </button>
            )}
            {onDelete && (
              <button onClick={onDelete} title="Delete" aria-label={`Delete ${ad.title}`} className="p-2 rounded-lg text-white/40 hover:text-red-400 hover:bg-white/5">
                <Trash2 size={17} />
              </button>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

// ── Performance ─────────────────────────────────────────────────────────────

/** Impressions per bar of the window; clicks and CTR are in each bar's tooltip and table row (one axis only). */
export function AdChart({ series, step, tz }: { series: AdReport['series']; step: Step; tz?: string }) {
  return (
    <TimeChart
      title={`Impressions ${perStepText(step)}`}
      series={series}
      step={step}
      tz={tz}
      height="h-40"
      parts={[{ label: 'impressions', cls: 'bg-brand-600', value: (d) => d.impressions }]}
      extra={[{ label: 'clicks', value: (d) => count(d.clicks) }, { label: 'CTR', value: (d) => percent(d.ctr) }]}
    />
  );
}

export function BreakdownTable({ title, rows }: { title: string; rows: { key: string; label: React.ReactNode; impressions: number; clicks: number; ctr: number }[] }) {
  return (
    <div className="card hover:border-white/5 overflow-x-auto">
      <h3 className="font-bold text-sm px-5 pt-4 pb-2">{title}</h3>
      {rows.length === 0 ? <p className="text-sm text-white/35 px-5 pb-5">No impressions in this period.</p> : (
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="text-[11px] uppercase tracking-wide text-white/35 text-left">
              <th className="font-semibold px-5 py-2">Name</th>
              <th className="font-semibold px-3 py-2 text-right">Impressions</th>
              <th className="font-semibold px-3 py-2 text-right">Clicks</th>
              <th className="font-semibold px-5 py-2 text-right">CTR</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-white/5">
                <td className="px-5 py-2.5 min-w-[160px]">{r.label}</td>
                <td className="px-3 py-2.5 text-right">{count(r.impressions)}</td>
                <td className="px-3 py-2.5 text-right">{count(r.clicks)}</td>
                <td className="px-5 py-2.5 text-right">{percent(r.ctr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Performance({ ads, adId, setAdId }: { ads: AdminAd[]; adId: number | null; setAdId: (id: number | null) => void }) {
  const toast = useToast();
  const [range, setRange] = useRange('30d', AD_PRESETS);
  const tick = useMinuteTick(isRolling(range));
  const [report, setReport] = useState<AdReport | null>(null);
  const query = rangeQuery(range);

  useEffect(() => { setReport(null); }, [query, adId]);
  useEffect(() => {
    api.get<AdReport>(`/admin/ads/stats?${query}${adId ? `&ad_id=${adId}` : ''}`).then(setReport).catch((err) => toast.error(err));
  }, [query, adId, tick, toast]);

  return (
    <div>
      <div className="flex flex-wrap items-start gap-2.5 mb-5">
        <RangePicker value={range} onChange={setRange} presets={AD_PRESETS} current={report?.range} />
        <select className="input w-auto py-2 text-sm max-w-xs" value={adId ?? ''} onChange={(e) => setAdId(e.target.value ? Number(e.target.value) : null)} aria-label="Campaign">
          <option value="">All campaigns</option>
          {ads.map((a) => <option key={a.id} value={a.id}>{a.title}{a.advertiser ? ` — ${a.advertiser}` : ''}</option>)}
        </select>
      </div>

      {!report ? <Skeleton className="h-72 rounded-xl" /> : (
        <div className="space-y-5">
          <ResolutionNote resolution={report.resolution} detailSince={report.detail_since} what="the ad counts" />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Stat icon={Eye} label="Impressions" value={count(report.totals.impressions)} hint={windowText(report.range)} />
            <Stat icon={MousePointerClick} label="Clicks" value={count(report.totals.clicks)} />
            <Stat icon={Percent} label="Click-through rate" value={percent(report.totals.ctr)} />
          </div>
          <AdChart series={report.series} step={report.range.step} tz={report.range.tz} />
          <div className="grid lg:grid-cols-2 gap-5">
            <BreakdownTable title="By placement" rows={report.by_placement.map((r) => ({ key: r.placement, label: r.label, ...r }))} />
            <BreakdownTable title="By device" rows={report.by_platform.map((r) => ({ key: r.platform, label: r.platform === 'web' ? 'Website' : 'App', ...r }))} />
          </div>
          {!adId && (
            <BreakdownTable title="By campaign" rows={report.by_ad.map((r) => ({
              key: String(r.id),
              label: (
                <button onClick={() => setAdId(r.id)} className="text-left hover:text-brand-300">
                  <span className="font-semibold">{r.title}</span>
                  <span className="text-white/40">{r.advertiser ? ` · ${r.advertiser}` : ''}</span>
                  <span className="ml-2"><Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge></span>
                </button>
              ),
              ...r,
            }))} />
          )}
          <p className="text-xs text-white/30">
            Counted by our own server: an impression is an ad at least half on screen for a second; repeats from the
            same viewer within 30 s, double clicks and known crawlers are not counted. No personal data is stored.
          </p>
        </div>
      )}
    </div>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────

type View = 'campaigns' | 'performance';

export default function AdminAds() {
  const toast = useToast();
  const readOnly = useReadOnly();
  const navigate = useNavigate();
  const [data, setData] = useState<AdminAdList | null>(null);
  const [view, setView] = useState<View>('campaigns');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<AdStatus | ''>('');
  const [placement, setPlacement] = useState<Placement | ''>('');
  const [device, setDevice] = useState<Device | ''>('');
  const [editing, setEditing] = useState<AdminAd | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<AdminAd | null>(null);
  const [statsFor, setStatsFor] = useState<number | null>(null);
  const [allAds, setAllAds] = useState<AdminAd[]>([]);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (status) params.set('status', status);
    if (placement) params.set('placement', placement);
    if (device) params.set('platform', device);
    try {
      const list = await api.get<AdminAdList>(`/admin/ads?${params}`);
      setData(list);
      if (!params.toString()) setAllAds(list.ads);
    } catch (err) {
      toast.error(err);
    }
  }, [q, status, placement, device, toast]);

  // Typing waits a moment before searching.
  useEffect(() => {
    const t = setTimeout(() => void load(), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  // The performance view's campaign picker lists every campaign, not just the filtered ones.
  useEffect(() => {
    if (view === 'performance') api.get<AdminAdList>('/admin/ads').then((l) => setAllAds(l.ads)).catch(() => {});
  }, [view]);

  const placements = data?.placements ?? [];
  const off = useMemo(() => placements.filter((p) => !p.enabled), [placements]);

  const toggle = async (ad: AdminAd) => {
    try {
      await api.patch<AdminAd>(`/admin/ads/${ad.id}/status`, { active: !ad.active });
      toast.success(ad.active ? `“${ad.title}” paused` : `“${ad.title}” activated`);
      await load();
    } catch (err) {
      toast.error(err);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api.delete(`/admin/ads/${deleting.id}`);
      toast.success(`“${deleting.title}” deleted`);
      setDeleting(null);
      await load();
    } catch (err) {
      toast.error(err);
    }
  };

  if (!data) return <Skeleton className="h-72 rounded-xl" />;

  const filtered = q || status || placement || device;

  return (
    <div>
      <Section
        title="Ads"
        description="Campaigns FTB sells directly to advertisers — uploaded, scheduled and served by our own server."
        actions={readOnly ? undefined : (
          <button onClick={() => setCreating(true)} className="btn-solid flex items-center gap-2">
            <Plus size={16} /> New campaign
          </button>
        )}
      >
        {(!data.ads_enabled || off.length > 0) && (
          <div className="mb-4 rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm text-amber-200/90 flex flex-wrap items-center gap-2">
            <AlertTriangle size={16} className="shrink-0" />
            <span className="flex-1 min-w-0">
              {!data.ads_enabled
                ? 'Ads are switched off — no campaign is shown on the website or the app.'
                : `${off.length} ${off.length === 1 ? 'placement is' : 'placements are'} switched off: ${off.map((p) => p.label).join(', ')}.`}
            </span>
            <Link to="/admin/settings" className="text-amber-100 underline underline-offset-2 flex items-center gap-1"><Settings size={14} /> Settings</Link>
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Stat icon={Megaphone} label="Running" value={data.counts.running} tone={data.counts.running ? undefined : 'warn'} />
          <Stat icon={CalendarClock} label="Scheduled" value={data.counts.scheduled} />
          <Stat icon={Pause} label="Paused" value={data.counts.inactive} />
          <Stat icon={CheckCircle2} label="Ended" value={data.counts.expired} />
        </div>
      </Section>

      <div className="flex gap-2 mb-5 border-b border-white/10 pb-3">
        {([['campaigns', 'Campaigns', Megaphone], ['performance', 'Performance', BarChart3]] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => setView(id)}
            className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-semibold transition-colors ${
              view === id ? 'bg-brand-400/15 text-brand-300 ring-1 ring-brand-400/40' : 'text-white/50 hover:text-white hover:bg-white/5'}`}
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      {view === 'performance' ? (
        <Performance ads={allAds} adId={statsFor} setAdId={setStatsFor} />
      ) : (
        <>
          <div className="flex flex-wrap gap-2.5 mb-4">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
              <input className="input pl-9 py-2 text-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, advertiser or notes…" aria-label="Search campaigns" />
            </div>
            <select className="input w-auto py-2 text-sm" value={status} onChange={(e) => setStatus(e.target.value as AdStatus | '')} aria-label="Status">
              <option value="">Any status</option>
              {(Object.keys(STATUS_LABEL) as AdStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]} ({data.counts[s]})</option>)}
            </select>
            <select className="input w-auto py-2 text-sm max-w-[220px]" value={placement} onChange={(e) => setPlacement(e.target.value as Placement | '')} aria-label="Placement">
              <option value="">Any placement</option>
              {placements.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            <select className="input w-auto py-2 text-sm" value={device} onChange={(e) => setDevice(e.target.value as Device | '')} aria-label="Device">
              <option value="">Any device</option>
              <option value="web">Shown on the website</option>
              <option value="app">Shown in the app</option>
              <option value="both">Website + app only</option>
            </select>
          </div>

          {data.ads.length === 0 ? (
            <EmptyState icon={Megaphone} title={filtered ? 'No campaign matches' : 'No campaigns yet'}>
              {filtered
                ? 'Try another status, placement or search.'
                : 'Create a campaign for an advertiser: upload their banner, pick where it shows and for how long.'}
            </EmptyState>
          ) : (
            <ul className="space-y-3">
              {data.ads.map((ad) => (
                <CampaignRow
                  key={ad.id}
                  ad={ad}
                  placements={placements}
                  onEdit={readOnly ? undefined : () => setEditing(ad)}
                  onToggle={readOnly ? undefined : () => void toggle(ad)}
                  onDelete={readOnly ? undefined : () => setDeleting(ad)}
                  onStats={() => navigate(`/admin/ads/${ad.id}`)}
                />
              ))}
            </ul>
          )}
        </>
      )}

      <AdEditor
        open={creating || !!editing}
        ad={editing}
        placements={placements}
        maxUploadMb={data.max_upload_mb}
        onClose={() => { setCreating(false); setEditing(null); }}
        onSaved={(saved, created) => {
          setCreating(false);
          setEditing(null);
          toast.success(created
            ? saved.status === 'running' ? `“${saved.title}” is live` : `“${saved.title}” saved — ${STATUS_LABEL[saved.status].toLowerCase()}`
            : `“${saved.title}” updated`);
          void load();
        }}
      />

      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete campaign"
        footer={
          <>
            <button onClick={() => setDeleting(null)} className="btn-ghost">Cancel</button>
            <button onClick={() => void remove()} className="btn-danger font-bold">Delete</button>
          </>
        }
      >
        <p className="text-sm text-white/70">
          Delete <strong>{deleting?.title}</strong>{deleting?.advertiser ? ` (${deleting.advertiser})` : ''}? Its banner and all of its
          impression and click statistics are removed. To stop it but keep the numbers, pause it instead.
        </p>
      </Modal>
    </div>
  );
}
