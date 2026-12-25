import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Copy, Download, ExternalLink, History, Info, KeyRound, Loader2, Package, Pencil,
  Power, PowerOff, Rocket, RotateCcw, ShieldAlert, Smartphone, Trash2, UploadCloud, X, XCircle,
} from 'lucide-react';
import { api, type ApiError } from '../../lib/client.js';
import {
  androidLabel, downloadBuild, formatDate, formatSize, publicLink, shortKey, uploadApk,
  type AdminApp, type AppDetail, type AppVersion, type Check, type UploadHandle, type UploadReview,
} from '../../lib/apps.js';
import { useToast } from '../../components/Toast.js';
import { Skeleton } from '../../components/Skeleton.js';
import { Badge, EmptyState, Modal, Section, Toggle, timeAgo, useReadOnly } from './ui.js';

/**
 * /admin/apps — the Android app's releases.
 *
 * Upload an APK and the server reads everything that matters out of it
 * (version, build code, package, signing key) and says whether phones will
 * accept it. Publish it with release notes, a minimum supported build and a
 * force-update switch, and it goes live: installed apps are offered it the
 * next time they open, and the website's download button serves it. Every
 * earlier build stays, so a bad release can be rolled back in one click.
 */
export default function AdminApps() {
  const toast = useToast();
  const readOnly = useReadOnly();
  const [apps, setApps] = useState<AdminApp[] | null>(null);
  const [slug, setSlug] = useState<string | null>(null);
  const [detail, setDetail] = useState<AppDetail | null>(null);

  useEffect(() => {
    api.get<AdminApp[]>('/admin/apps')
      .then((list) => { setApps(list); setSlug((s) => s ?? list[0]?.slug ?? null); })
      .catch((err) => { toast.error(err); setApps([]); });
  }, [toast]);

  const load = useCallback(async (s: string) => {
    try {
      setDetail(await api.get<AppDetail>(`/admin/apps/${s}`));
    } catch (err) {
      toast.error(err);
    }
  }, [toast]);

  useEffect(() => {
    setDetail(null);
    if (slug) void load(slug);
  }, [slug, load]);

  /** Every change answers with the whole app + history, so the page never goes stale. */
  const adopt = useCallback((d: AppDetail) => {
    setDetail(d);
    setApps((list) => list?.map((a) => (a.slug === d.app.slug ? d.app : a)) ?? null);
    if (d.message) toast.success(d.message);
  }, [toast]);

  return (
    <Section
      title="Android app"
      description="Publish new builds, control who must update, and roll back a bad release in one click."
      actions={
        <a href="/app" target="_blank" rel="noreferrer" className="btn-ghost text-sm px-3.5 py-2 flex items-center gap-1.5">
          Download page <ExternalLink size={14} />
        </a>
      }
    >
      {apps && apps.length > 1 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar mb-5">
          {apps.map((a) => (
            <button key={a.slug} onClick={() => setSlug(a.slug)}
              className={`px-3.5 py-2 rounded-lg text-sm font-semibold whitespace-nowrap ring-1 transition-colors ${
                a.slug === slug ? 'bg-brand-400/15 text-brand-300 ring-brand-400/40' : 'text-white/55 ring-white/10 hover:text-white'}`}>
              {a.name}
            </button>
          ))}
        </div>
      )}

      {apps && apps.length === 0 ? (
        <EmptyState icon={Smartphone} title="No apps configured">
          The apps table is empty. Restart the server — it adds GoalStream for Android on start-up.
        </EmptyState>
      ) : !detail ? (
        <div className="space-y-4">
          <Skeleton className="h-56 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
        </div>
      ) : (
        <div className="grid lg:grid-cols-5 gap-5 items-start">
          <div className="lg:col-span-3 space-y-5 min-w-0">
            <LiveRelease app={detail.app} />
            {!readOnly && <PublishPanel key={detail.app.slug} app={detail.app} onPublished={adopt} />}
            <VersionHistory app={detail.app} versions={detail.versions} onChanged={adopt} />
          </div>
          <div className="lg:col-span-2 space-y-5 min-w-0 lg:sticky lg:top-36">
            <HowItWorks app={detail.app} />
            <ListingDetails key={`d-${detail.app.slug}-${detail.app.updated_at}`} app={detail.app} onSaved={adopt} />
          </div>
        </div>
      )}
    </Section>
  );
}

// ── Bits ────────────────────────────────────────────────────────────────────

function Fact({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'col-span-2 sm:col-span-3' : ''}>
      <dt className="text-[11px] font-bold uppercase tracking-wide text-white/35">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold text-white/90 break-words">{children}</dd>
    </div>
  );
}

function Notes({ lines, max }: { lines: string[]; max?: number }) {
  const shown = max ? lines.slice(0, max) : lines;
  return (
    <ul className="space-y-1">
      {shown.map((l, i) => (
        <li key={i} className="flex gap-2 text-sm text-white/70">
          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
          <span className="min-w-0">{l}</span>
        </li>
      ))}
      {max && lines.length > max && <li className="text-xs text-white/35 pl-3.5">+{lines.length - max} more</li>}
    </ul>
  );
}

const CHECK_STYLE: Record<Check['level'], { icon: typeof Info; cls: string }> = {
  ok: { icon: CheckCircle2, cls: 'text-green-400' },
  warning: { icon: AlertTriangle, cls: 'text-amber-300' },
  error: { icon: XCircle, cls: 'text-red-300' },
};

function CheckList({ checks }: { checks: Check[] }) {
  // Problems first, so the reason a build can't go out is the first thing read.
  const order = { error: 0, warning: 1, ok: 2 };
  return (
    <ul className="space-y-2">
      {[...checks].sort((a, b) => order[a.level] - order[b.level]).map((c) => {
        const { icon: Icon, cls } = CHECK_STYLE[c.level];
        return (
          <li key={c.code} className="flex gap-2.5 text-sm">
            <Icon size={17} className={`${cls} shrink-0 mt-0.5`} />
            <span className={c.level === 'ok' ? 'text-white/65' : 'text-white/85'}>{c.message}</span>
          </li>
        );
      })}
    </ul>
  );
}

function useCopy() {
  const toast = useToast();
  return (text: string, what: string) => {
    navigator.clipboard?.writeText(text).then(() => toast.success(`${what} copied`), () => toast.error('Copying is blocked in this browser'));
  };
}

function DownloadButton({ app, v, compact }: { app: AdminApp; v: AppVersion; compact?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { await downloadBuild(app.slug, v); } catch (err) { toast.error(err); } finally { setBusy(false); }
  };
  if (compact) {
    return (
      <button onClick={go} disabled={busy || v.file_missing} title={`Download ${v.version_name}`} aria-label={`Download ${v.version_name}`}
        className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-white/10 text-white/60 hover:text-white hover:border-brand-400/60 transition-colors disabled:opacity-40">
        {busy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
      </button>
    );
  }
  return (
    <button onClick={go} disabled={busy || v.file_missing} className="btn-ghost text-sm px-3.5 py-2 inline-flex items-center gap-1.5 disabled:opacity-40">
      {busy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} Download APK
    </button>
  );
}

// ── The live release ────────────────────────────────────────────────────────

function LiveRelease({ app }: { app: AdminApp }) {
  const copy = useCopy();
  const v = app.active;
  const link = publicLink(`/api/apps/${app.slug}/download`);
  return (
    <div className="card p-5 sm:p-6 hover:border-white/5 relative overflow-hidden">
      <div className="pointer-events-none absolute -top-24 -right-24 h-56 w-56 rounded-full bg-brand-400/10 blur-3xl" />
      <div className="relative flex flex-wrap items-start gap-4">
        <span className="h-14 w-14 rounded-2xl bg-brand-trail flex items-center justify-center shadow-brand shrink-0">
          <Smartphone size={26} className="text-ink-950" />
        </span>
        {/* Wide enough for the name; on a phone the download button wraps below. */}
        <div className="min-w-[11rem] flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xl font-extrabold">{app.name}</h3>
            {v ? (
              <Badge tone="green"><span className="h-1.5 w-1.5 rounded-full bg-green-400 animate-pulse" /> Live · v{v.version_name}</Badge>
            ) : (
              <Badge tone="amber"><AlertTriangle size={12} /> {app.version_count ? 'Nothing live' : 'Not published yet'}</Badge>
            )}
          </div>
          <p className="text-xs text-white/40 mt-1 font-mono truncate">{app.package_name ?? 'any package'} · ?app={app.slug}</p>
        </div>
        {v && <DownloadButton app={app} v={v} />}
      </div>

      {v ? (
        <>
          {v.file_missing && (
            <p className="relative mt-4 flex gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-200">
              <AlertTriangle size={16} className="shrink-0 mt-0.5" />
              The live build's APK is missing from the server's storage folder, so downloads fail. Publish a new build or activate another one.
            </p>
          )}
          <dl className="relative mt-5 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-4">
            <Fact label="Version">{v.version_name}</Fact>
            <Fact label="Build code"><span className="tabular-nums">{v.version_code}</span></Fact>
            <Fact label="Size">{formatSize(v.file_size)}</Fact>
            <Fact label="Must update">
              {v.force_update
                ? <span className="text-red-300">Everyone older (forced)</span>
                : v.minimum_version_code > 0 ? <span className="text-amber-300">Below build {v.minimum_version_code}</span> : <span className="text-white/60">Nobody — optional</span>}
            </Fact>
            <Fact label="Downloads"><span className="tabular-nums">{v.download_count.toLocaleString()}</span>
              <span className="text-white/35 font-normal"> · {app.total_downloads.toLocaleString()} all builds</span></Fact>
            <Fact label="Requires">{androidLabel(v.min_sdk) ?? '—'}</Fact>
            <Fact label="Published" wide>
              {formatDate(v.published_at)}
              <span className="text-white/35 font-normal"> · {timeAgo(v.published_at)}{v.published_by ? ` by ${v.published_by}` : ''}</span>
            </Fact>
            <Fact label="Signing key" wide>
              <span className="font-mono text-xs text-white/60" title={v.signer_sha256 ?? ''}>{v.signer_sha256 ?? 'unknown'}</span>
              {v.debug_signed && <span className="ml-2"><Badge tone="amber">debug key</Badge></span>}
            </Fact>
          </dl>
          {v.release_notes_list.length > 0 && (
            <div className="relative mt-5 rounded-xl bg-white/[0.03] border border-white/5 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-white/35 mb-2">What's new</p>
              <Notes lines={v.release_notes_list} />
            </div>
          )}
          <div className="relative mt-4 flex items-center gap-2 rounded-lg bg-pitch-900/70 border border-white/5 px-3 py-2">
            <span className="text-xs text-white/40 shrink-0">Public link</span>
            <code className="text-xs text-white/65 truncate flex-1">{link}</code>
            <button onClick={() => copy(link, 'Download link')} className="p-1.5 text-white/45 hover:text-brand-300 transition-colors" aria-label="Copy download link">
              <Copy size={14} />
            </button>
          </div>
        </>
      ) : (
        <p className="relative mt-4 text-sm text-white/50">
          {app.version_count
            ? 'Every build is switched off: phones are offered no update and the download page has nothing to download. Activate a build below.'
            : 'Upload the first APK below. Once it is live, the app checks for it on every launch and the website can offer it for download.'}
        </p>
      )}
    </div>
  );
}

// ── Publish ─────────────────────────────────────────────────────────────────

type Stage =
  | { kind: 'idle' }
  | { kind: 'uploading'; file: File; sent: number; total: number; handle: UploadHandle }
  | { kind: 'review'; review: UploadReview }
  | { kind: 'publishing'; review: UploadReview };

function PublishPanel({ app, onPublished }: { app: AdminApp; onPublished: (d: AppDetail) => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage>({ kind: 'idle' });
  const [dragging, setDragging] = useState(false);
  const [notes, setNotes] = useState('');
  const [minimum, setMinimum] = useState('0');
  const [force, setForce] = useState(false);
  const [activate, setActivate] = useState(true);
  const [override, setOverride] = useState(false);

  // Leaving mid-upload would silently throw the upload away.
  useEffect(() => {
    if (stage.kind !== 'uploading' && stage.kind !== 'publishing') return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [stage.kind]);

  const start = (file: File | undefined | null) => {
    if (!file || stage.kind === 'uploading' || stage.kind === 'publishing') return;
    if (!/\.apk$/i.test(file.name)) return toast.error('Choose an .apk file (build it with flutter build apk --release)');
    if (file.size > app.max_upload_mb * 1024 * 1024) return toast.error(`The APK is larger than the ${app.max_upload_mb} MB limit`);
    if (stage.kind === 'review') void api.delete(`/admin/apps/${app.slug}/uploads/${stage.review.upload_id}`).catch(() => null);

    const handle = uploadApk(app.slug, file, (sent, total) =>
      setStage((s) => (s.kind === 'uploading' && s.handle === handle ? { ...s, sent, total } : s)));
    setStage({ kind: 'uploading', file, sent: 0, total: file.size, handle });
    handle.promise.then((review) => {
      setNotes('');
      setMinimum(String(app.active?.minimum_version_code ?? 0));
      setForce(false);
      setActivate(true);
      setOverride(false);
      setStage({ kind: 'review', review });
    }).catch((err: ApiError) => {
      setStage({ kind: 'idle' });
      if (!err?.data?.cancelled) toast.error(err);
    });
    if (input.current) input.current.value = '';
  };

  const discard = () => {
    if (stage.kind !== 'review') return;
    void api.delete(`/admin/apps/${app.slug}/uploads/${stage.review.upload_id}`).catch(() => null);
    setStage({ kind: 'idle' });
  };

  const review = stage.kind === 'review' || stage.kind === 'publishing' ? stage.review : null;
  const minNumber = Number(minimum || 0);
  const minProblem = !review ? null
    : !Number.isInteger(minNumber) || minNumber < 0 ? 'Enter 0 or a whole build number'
      : minNumber > review.version_code ? `Can't be higher than this build (${review.version_code})` : null;
  const canPublish = !!review && (review.publishable || (review.needs_override && override)) && !minProblem;

  const publish = async () => {
    if (!review || !canPublish) return;
    setStage({ kind: 'publishing', review });
    try {
      const d = await api.post<AppDetail>(`/admin/apps/${app.slug}/versions`, {
        upload_id: review.upload_id,
        release_notes: notes,
        minimum_version_code: minNumber,
        force_update: force,
        activate,
        override_signing_checks: override,
      });
      setStage({ kind: 'idle' });
      onPublished(d);
    } catch (err) {
      const status = (err as ApiError).status;
      // Gone: the upload expired or was published elsewhere — start over.
      setStage(status === 410 ? { kind: 'idle' } : { kind: 'review', review });
      toast.error(err);
    }
  };

  const busy = stage.kind === 'publishing';

  return (
    <div className="card p-5 sm:p-6 hover:border-white/5">
      <div className="flex flex-wrap items-center gap-2 pb-4 mb-4 border-b border-white/5">
        <UploadCloud size={18} className="text-brand-300" />
        <h3 className="font-bold flex-1">Publish a new version</h3>
        <span className="text-xs text-white/40">
          {app.highest_version_code !== null ? `Next build must be above ${app.highest_version_code}` : 'First release'}
        </span>
      </div>

      {stage.kind === 'idle' && (
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); start(e.dataTransfer.files?.[0]); }}
          className={`w-full rounded-xl border-2 border-dashed px-5 py-9 text-center transition-colors ${
            dragging ? 'border-brand-400 bg-brand-400/10' : 'border-white/12 hover:border-brand-400/50 hover:bg-white/[0.02]'}`}
        >
          <span className="mx-auto mb-3 h-12 w-12 rounded-full bg-brand-400/12 ring-1 ring-brand-400/30 flex items-center justify-center text-brand-300">
            <UploadCloud size={22} />
          </span>
          <p className="font-semibold">Drop the APK here, or click to choose</p>
          <p className="text-xs text-white/40 mt-1">
            <code className="text-white/55">flutter build apk --release</code> → build/app/outputs/flutter-apk/app-release.apk · up to {app.max_upload_mb} MB
          </p>
          <p className="text-xs text-white/35 mt-2">Nothing changes for users until you press Publish.</p>
        </button>
      )}
      <input ref={input} type="file" accept=".apk,application/vnd.android.package-archive" className="hidden"
        onChange={(e) => start(e.target.files?.[0])} />

      {stage.kind === 'uploading' && (() => {
        const pct = stage.total ? Math.round((stage.sent / stage.total) * 100) : 0;
        const done = pct >= 100;
        return (
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <div className="flex items-center gap-3">
              <Package size={20} className="text-brand-300 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold truncate">{stage.file.name}</p>
                <p className="text-xs text-white/45">
                  {done ? 'Uploaded — reading the version and signing key…' : `${formatSize(stage.sent)} of ${formatSize(stage.total)}`}
                </p>
              </div>
              <span className="text-lg font-black tabular-nums text-brand-300">{pct}%</span>
            </div>
            <div className="mt-3 h-2 rounded-full bg-white/8 overflow-hidden">
              <div className={`h-full rounded-full bg-brand-trail transition-[width] duration-300 ${done ? 'animate-pulse' : ''}`} style={{ width: `${Math.max(2, pct)}%` }} />
            </div>
            {!done && (
              <button onClick={() => stage.handle.cancel()} className="mt-3 text-sm text-white/50 hover:text-red-300 transition-colors">Cancel upload</button>
            )}
          </div>
        );
      })()}

      {review && (
        <div className="space-y-5">
          <div className={`rounded-xl border p-4 ${
            review.publishable ? 'border-green-500/30 bg-green-500/[0.06]' : review.needs_override ? 'border-amber-400/30 bg-amber-400/[0.06]' : 'border-red-500/30 bg-red-500/[0.06]'}`}>
            <div className="flex flex-wrap items-start gap-3">
              <Package size={20} className="text-white/60 mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold truncate">{review.file_name}</p>
                <p className="text-xs text-white/45">{formatSize(review.file_size)} · checked on the server</p>
              </div>
              {!busy && (
                <button onClick={discard} className="text-sm text-white/45 hover:text-white inline-flex items-center gap-1" aria-label="Discard this upload">
                  <X size={15} /> Discard
                </button>
              )}
            </div>
            <dl className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Fact label="Version">{review.version_name}</Fact>
              <Fact label="Build code"><span className="tabular-nums">{review.version_code}</span></Fact>
              <Fact label="Requires">{androidLabel(review.min_sdk) ?? '—'}</Fact>
              <Fact label="Signing key"><span className="font-mono text-xs" title={review.signer_sha256 ?? ''}>{shortKey(review.signer_sha256)}</span></Fact>
            </dl>
            <div className="mt-4 pt-4 border-t border-white/8">
              <CheckList checks={review.checks} />
            </div>
          </div>

          {(review.publishable || review.needs_override) && (
            <>
              <div>
                <label htmlFor="rel-notes" className="label">What's new</label>
                <textarea id="rel-notes" className="input min-h-[110px] text-sm" value={notes} maxLength={5000} disabled={busy}
                  onChange={(e) => setNotes(e.target.value)} placeholder={'Faster live scores\nNew league filters\nBug fixes'} />
                <p className="text-xs text-white/40 mt-1.5">One item per line. Shown in the app's update prompt and on the download page.</p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <Toggle checked={activate} onChange={setActivate} disabled={busy} label="Go live now"
                  hint={activate ? 'Phones are offered it the next time they open the app.' : 'Stored switched off — activate it from the history when ready.'} />
                <Toggle checked={force} onChange={setForce} disabled={busy} tone="danger" label="Force update"
                  hint="Every older install must update before it can be used. For security fixes or breaking changes." />
              </div>

              <div>
                <label htmlFor="rel-min" className="label">Minimum supported build</label>
                <div className="flex flex-wrap items-center gap-2">
                  <input id="rel-min" className="input w-32 tabular-nums" type="number" min={0} max={review.version_code} step={1}
                    value={minimum} disabled={busy || force} onChange={(e) => setMinimum(e.target.value)} />
                  <button type="button" disabled={busy || force} onClick={() => setMinimum('0')}
                    className={`pill ${minNumber === 0 ? 'bg-brand-400/15 text-brand-300 ring-brand-400/30' : 'bg-white/5 text-white/55 ring-white/10 hover:text-white'}`}>
                    0 · nobody
                  </button>
                  {app.active && app.active.version_code <= review.version_code && (
                    <button type="button" disabled={busy || force} onClick={() => setMinimum(String(app.active!.version_code))}
                      className={`pill ${minNumber === app.active.version_code ? 'bg-amber-400/15 text-amber-300 ring-amber-400/30' : 'bg-white/5 text-white/55 ring-white/10 hover:text-white'}`}>
                      {app.active.version_code} · older than live v{app.active.version_name}
                    </button>
                  )}
                </div>
                <p className={`text-xs mt-1.5 ${minProblem ? 'text-red-300' : 'text-white/40'}`}>
                  {minProblem ?? (force
                    ? 'Force update is on — every older install must update.'
                    : 'Installs below this build must update before they can continue; newer ones may update later.')}
                </p>
              </div>

              {review.needs_override && (
                <Toggle checked={override} onChange={setOverride} disabled={busy} tone="danger" label="Override signing-key checks"
                  hint="Only for a deliberate key change. Android refuses the update on every phone that has the old build — those users must uninstall and reinstall." />
              )}

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                <p className="text-xs text-white/35 mr-auto max-w-sm">The live release changes only after the APK is stored and verified — a failure changes nothing.</p>
                <button onClick={discard} disabled={busy} className="btn-ghost text-sm px-4 py-2">Cancel</button>
                <button onClick={publish} disabled={!canPublish || busy} className="btn-primary text-sm px-5 py-2 inline-flex items-center gap-2">
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <Rocket size={16} />}
                  {busy ? 'Publishing…' : activate ? `Publish v${review.version_name}` : 'Upload without going live'}
                </button>
              </div>
            </>
          )}

          {!review.publishable && !review.needs_override && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-white/55">Fix the problem above, rebuild, and upload the new APK.</p>
              <button onClick={() => input.current?.click()} className="btn-solid text-sm px-4 py-2 inline-flex items-center gap-1.5">
                <UploadCloud size={15} /> Choose another APK
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── History ─────────────────────────────────────────────────────────────────

type Pending = { kind: 'activate' | 'deactivate' | 'delete'; v: AppVersion } | null;

function VersionHistory({ app, versions, onChanged }: { app: AdminApp; versions: AppVersion[]; onChanged: (d: AppDetail) => void }) {
  const readOnly = useReadOnly();
  const toast = useToast();
  const [pending, setPending] = useState<Pending>(null);
  const [editing, setEditing] = useState<AppVersion | null>(null);
  const [busy, setBusy] = useState(false);
  const live = app.active;

  const run = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const url = `/admin/apps/${app.slug}/versions/${pending.v.id}`;
      onChanged(pending.kind === 'delete'
        ? await api.delete<AppDetail>(url)
        : await api.patch<AppDetail>(url, { is_active: pending.kind === 'activate' }));
      setPending(null);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  const rollback = (v: AppVersion) => !!live && v.version_code < live.version_code;

  return (
    <div className="card p-5 sm:p-6 hover:border-white/5">
      <div className="flex items-center gap-2 pb-4 border-b border-white/5">
        <History size={18} className="text-brand-300" />
        <h3 className="font-bold flex-1">Version history</h3>
        <span className="text-xs text-white/40">{versions.length} build{versions.length === 1 ? '' : 's'}</span>
      </div>

      {versions.length === 0 ? (
        <p className="py-10 text-center text-sm text-white/40">No builds yet — publish the first one above.</p>
      ) : (
        <ul className="divide-y divide-white/5">
          {versions.map((v) => (
            <li key={v.id} className={`py-4 flex flex-wrap items-start gap-x-4 gap-y-3 ${v.is_active ? '' : 'opacity-90'}`}>
              <div className="min-w-[12rem] flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-white">v{v.version_name}</span>
                  <span className="text-xs text-white/40 tabular-nums mr-1">build {v.version_code}</span>
                  {v.is_active ? <Badge tone="green"><CheckCircle2 size={12} /> Live</Badge> : <Badge>Off</Badge>}
                  {v.force_update && <Badge tone="red"><ShieldAlert size={12} /> Forced</Badge>}
                  {!v.force_update && v.minimum_version_code > 0 && <Badge tone="amber">min {v.minimum_version_code}</Badge>}
                  {v.debug_signed && <Badge tone="amber"><KeyRound size={12} /> debug key</Badge>}
                  {v.file_missing && <Badge tone="red"><AlertTriangle size={12} /> APK missing</Badge>}
                </div>
                <p className="text-xs text-white/40 mt-1">
                  {formatDate(v.published_at)}{v.published_by ? ` · ${v.published_by}` : ''} · {formatSize(v.file_size)} · {v.download_count.toLocaleString()} download{v.download_count === 1 ? '' : 's'}
                </p>
                {v.release_notes_list.length > 0 && <div className="mt-2"><Notes lines={v.release_notes_list} max={3} /></div>}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <DownloadButton app={app} v={v} compact />
                {!readOnly && <>
                <button onClick={() => setEditing(v)} title="Edit notes and update rules" aria-label={`Edit ${v.version_name}`}
                  className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-white/10 text-white/60 hover:text-white hover:border-brand-400/60 transition-colors">
                  <Pencil size={15} />
                </button>
                {v.is_active ? (
                  <button onClick={() => setPending({ kind: 'deactivate', v })}
                    className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-400/10 text-amber-200 text-sm font-semibold hover:bg-amber-400/20 transition-colors">
                    <PowerOff size={15} /> Switch off
                  </button>
                ) : (
                  <>
                    <button onClick={() => setPending({ kind: 'activate', v })} disabled={v.file_missing}
                      className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg bg-brand-400 hover:bg-brand-300 text-ink-950 text-sm font-bold transition-colors disabled:opacity-40">
                      {rollback(v) ? <RotateCcw size={15} /> : <Power size={15} />} {rollback(v) ? 'Roll back' : 'Go live'}
                    </button>
                    <button onClick={() => setPending({ kind: 'delete', v })} title="Delete this build" aria-label={`Delete ${v.version_name}`}
                      className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-white/10 text-white/50 hover:text-red-300 hover:border-red-500/40 transition-colors">
                      <Trash2 size={15} />
                    </button>
                  </>
                )}
                </>}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={!!pending}
        onClose={() => !busy && setPending(null)}
        title={!pending ? '' : pending.kind === 'delete' ? `Delete v${pending.v.version_name}?` : pending.kind === 'deactivate'
          ? `Switch off v${pending.v.version_name}?` : rollback(pending.v) ? `Roll back to v${pending.v.version_name}?` : `Make v${pending.v.version_name} live?`}
        footer={
          <>
            <button onClick={() => setPending(null)} disabled={busy} className="btn-ghost">Cancel</button>
            <button onClick={run} disabled={busy} className={pending?.kind === 'activate' ? 'btn-solid' : 'btn-danger font-bold'}>
              {busy ? 'Working…' : pending?.kind === 'delete' ? 'Delete build' : pending?.kind === 'deactivate' ? 'Switch off' : pending && rollback(pending.v) ? 'Roll back' : 'Go live'}
            </button>
          </>
        }
      >
        {pending?.kind === 'activate' && (
          <div className="space-y-3 text-sm text-white/70">
            <p>
              <b className="text-white">v{pending.v.version_name}</b> (build {pending.v.version_code}) becomes the build phones are offered and the website's download.
              {live && <> v{live.version_name} is switched off, but stays in the history.</>}
            </p>
            {rollback(pending.v) && live && (
              <p className="rounded-lg border border-amber-400/25 bg-amber-400/10 px-3.5 py-2.5 text-amber-100/90">
                Phones that already installed v{live.version_name} keep it — Android can't install an older build over a newer one.
                New installs, and phones older than v{pending.v.version_name}, get v{pending.v.version_name}.
              </p>
            )}
          </div>
        )}
        {pending?.kind === 'deactivate' && (
          <p className="text-sm text-white/70">
            Nothing will be offered to phones, and the download page will have nothing to download, until you make another build live. Use this to pull a bad release.
          </p>
        )}
        {pending?.kind === 'delete' && (
          <p className="text-sm text-white/70">
            The build and its APK ({formatSize(pending.v.file_size)}) are removed from the server. This can't be undone — you would have to upload the APK again.
          </p>
        )}
      </Modal>

      {editing && <EditVersion app={app} v={editing} onClose={() => setEditing(null)} onSaved={(d) => { setEditing(null); onChanged(d); }} />}
    </div>
  );
}

function EditVersion({ app, v, onClose, onSaved }: { app: AdminApp; v: AppVersion; onClose: () => void; onSaved: (d: AppDetail) => void }) {
  const toast = useToast();
  const [notes, setNotes] = useState(v.release_notes);
  const [minimum, setMinimum] = useState(String(v.minimum_version_code));
  const [force, setForce] = useState(v.force_update);
  const [busy, setBusy] = useState(false);
  const min = Number(minimum || 0);
  const problem = !Number.isInteger(min) || min < 0 ? 'Enter 0 or a whole build number' : min > v.version_code ? `Can't be higher than ${v.version_code}` : null;

  const save = async () => {
    if (problem) return;
    setBusy(true);
    try {
      onSaved(await api.patch<AppDetail>(`/admin/apps/${app.slug}/versions/${v.id}`, { release_notes: notes, minimum_version_code: min, force_update: force }));
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={() => !busy && onClose()} title={`Edit v${v.version_name} · build ${v.version_code}`}
      footer={
        <>
          <button onClick={onClose} disabled={busy} className="btn-ghost">Cancel</button>
          <button onClick={save} disabled={busy || !!problem} className="btn-solid">{busy ? 'Saving…' : 'Save'}</button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-xs text-white/45">The APK itself is not changed.{v.is_active ? ' Phones see the new rules on their next launch.' : ''}</p>
        <div>
          <label htmlFor="ev-notes" className="label">What's new</label>
          <textarea id="ev-notes" className="input min-h-[120px] text-sm" maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <p className="text-xs text-white/40 mt-1.5">One item per line.</p>
        </div>
        <div>
          <label htmlFor="ev-min" className="label">Minimum supported build</label>
          <input id="ev-min" className="input w-32 tabular-nums" type="number" min={0} max={v.version_code} value={minimum}
            disabled={force} onChange={(e) => setMinimum(e.target.value)} />
          <p className={`text-xs mt-1.5 ${problem ? 'text-red-300' : 'text-white/40'}`}>{problem ?? 'Installs below this build must update. 0 = nobody is forced.'}</p>
        </div>
        <Toggle checked={force} onChange={setForce} tone="danger" label="Force update" hint="Every older install must update before it can be used." />
      </div>
    </Modal>
  );
}

// ── Side panel ──────────────────────────────────────────────────────────────

function HowItWorks({ app }: { app: AdminApp }) {
  return (
    <div className="card p-5 hover:border-white/5">
      <div className="flex items-center gap-2 mb-3">
        <Info size={17} className="text-brand-300" />
        <h3 className="font-bold">How phones update</h3>
      </div>
      <ol className="space-y-3 text-sm text-white/60">
        <li className="flex gap-3"><Step n={1} /><span>Every time the app opens it asks the server which build is live (<code className="text-white/75">/api/app-version?app={app.slug}</code>).</span></li>
        <li className="flex gap-3"><Step n={2} /><span>If the live build is newer, it offers <b className="text-white/85">Update now</b> or <b className="text-white/85">Later</b> (asked again after a day).</span></li>
        <li className="flex gap-3"><Step n={3} /><span>Below the <b className="text-white/85">minimum build</b>, or with <b className="text-white/85">Force update</b> on, the prompt can't be dismissed — even offline.</span></li>
        <li className="flex gap-3"><Step n={4} /><span>The app downloads the APK, checks its SHA-256, and opens Android's installer.</span></li>
      </ol>
      <div className="mt-4 pt-4 border-t border-white/5 flex gap-2.5 text-xs text-white/50">
        <KeyRound size={15} className="shrink-0 mt-0.5 text-white/40" />
        <p>
          Android only installs an update signed with the <b className="text-white/75">same key</b> as the installed app
          {app.signer_sha256 ? <> — here <code className="text-white/70">{shortKey(app.signer_sha256)}</code>{app.signer_subject ? ` (${app.signer_subject})` : ''}</> : null}.
          Uploads signed with any other key are refused.
        </p>
      </div>
    </div>
  );
}

function Step({ n }: { n: number }) {
  return <span className="h-6 w-6 shrink-0 rounded-full bg-brand-400/15 ring-1 ring-brand-400/30 text-brand-300 text-xs font-bold flex items-center justify-center">{n}</span>;
}

function ListingDetails({ app, onSaved }: { app: AdminApp; onSaved: (d: AppDetail) => void }) {
  const toast = useToast();
  const readOnly = useReadOnly();
  const [form, setForm] = useState({ name: app.name, description: app.description ?? '', package_name: app.package_name ?? '' });
  const [busy, setBusy] = useState(false);
  const dirty = form.name !== app.name || form.description !== (app.description ?? '') || form.package_name !== (app.package_name ?? '');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      onSaved({ ...(await api.patch<AppDetail>(`/admin/apps/${app.slug}`, form)), message: 'Details saved' });
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="card p-5 hover:border-white/5">
      <fieldset disabled={readOnly} className="space-y-4">
      <div>
        <h3 className="font-bold">Download page details</h3>
        <p className="text-xs text-white/40 mt-0.5">What the website shows beside the download button.</p>
      </div>
      <div>
        <label htmlFor="ad-name" className="label">Name</label>
        <input id="ad-name" className="input" maxLength={100} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </div>
      <div>
        <label htmlFor="ad-desc" className="label">Description</label>
        <textarea id="ad-desc" className="input min-h-[80px] text-sm" maxLength={500} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </div>
      <div>
        <label htmlFor="ad-pkg" className="label">Package name</label>
        <input id="ad-pkg" className="input font-mono text-sm" value={form.package_name} spellCheck={false} autoCapitalize="none"
          placeholder="com.goalstream.app" onChange={(e) => setForm({ ...form, package_name: e.target.value })} />
        <p className="text-xs text-white/40 mt-1.5">Uploads for any other package are refused. Matches applicationId in android/app/build.gradle.kts.</p>
      </div>
      {!readOnly && (
        <div className="flex justify-end">
          <button type="submit" disabled={!dirty || busy} className="btn-solid text-sm px-4 py-2">{busy ? 'Saving…' : 'Save details'}</button>
        </div>
      )}
      </fieldset>
    </form>
  );
}
