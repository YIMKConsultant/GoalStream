import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Clapperboard, Play, RefreshCw, RotateCcw, Search, SearchX, SkipForward, X } from 'lucide-react';
import { fetchHighlights } from '../lib/api.js';
import { Skeleton, SkeletonGroup } from '../components/Skeleton.js';
import LeagueBadge from '../components/LeagueBadge.js';
import { ago } from '../lib/ago.js';
import type { Highlight } from '../types.js';
import { usePageSeo } from '../lib/seo.js';

/**
 * Match highlights from the last seven days — gathered by the server from the
 * official league and broadcaster channels on YouTube (HIGHLIGHT_CHANNELS),
 * grouped by day, newest first. The server lists only videos that play in
 * the visitor's country and may play on other sites. Every card plays here,
 * in YouTube's embedded player — nothing sends the visitor off to YouTube —
 * and the next highlight is always one tap away.
 */

const chip = (on: boolean) =>
  'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors ' +
  (on ? 'text-brand-300 bg-brand-400/15 ring-1 ring-brand-400/40' : 'text-white/55 hover:text-white bg-white/[0.04] ring-1 ring-white/10');

/** "Today", "Yesterday", or "Saturday 10 October". */
function dayLabel(iso: string): string {
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(d)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
}

/** The 1280px thumbnail, or the 480px one when a video has no large one. */
function Thumbnail({ item, className = '' }: { item: Highlight; className?: string }) {
  const [src, setSrc] = useState(item.thumbnail);
  useEffect(() => setSrc(item.thumbnail), [item.thumbnail]);
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      // YouTube answers a missing maxres thumbnail with a small grey placeholder (120px wide).
      onLoad={(e) => { if (src === item.thumbnail && e.currentTarget.naturalWidth < 200) setSrc(item.thumbnailFallback); }}
      onError={() => { if (src !== item.thumbnailFallback) setSrc(item.thumbnailFallback); }}
      className={`w-full h-full object-cover ${className}`}
    />
  );
}

function HighlightCard({ item, onPlay }: { item: Highlight; onPlay: () => void }) {
  return (
    <button onClick={onPlay} className="card group text-left overflow-hidden flex flex-col">
      <div className="relative aspect-video bg-pitch-700 overflow-hidden">
        <Thumbnail item={item} className="transition-transform duration-300 group-hover:scale-[1.03]" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="w-12 h-12 rounded-full bg-black/55 ring-1 ring-white/30 backdrop-blur-sm flex items-center justify-center group-hover:bg-brand-500 group-hover:ring-brand-400 transition-colors">
            <Play size={20} className="text-white ml-0.5" fill="currentColor" />
          </span>
        </span>
        <span className="absolute left-2.5 bottom-2.5 flex items-center gap-1.5 rounded-md bg-black/60 backdrop-blur-sm pl-1 pr-2 py-1 text-[11px] font-bold text-white/90">
          <LeagueBadge logo={item.logo} country="International" size="sm" />
          {item.competition}
        </span>
      </div>
      <div className="p-3.5 flex flex-col flex-1">
        <h3 className="text-sm font-bold leading-snug line-clamp-2 group-hover:text-brand-300 transition-colors">{item.title}</h3>
        <p className="mt-auto pt-2 text-[11px] text-white/60">
          <span className="font-semibold text-white/55">{item.channel}</span> · <time dateTime={item.publishedAt}>{ago(item.publishedAt)}</time>
        </p>
      </div>
    </button>
  );
}

// ── YouTube's IFrame player API ────────────────────────────────────────────
// The video plays here, in YouTube's embedded player. Driving it through the
// API (not a bare iframe) lets the page answer the two moments where the
// player would otherwise send the viewer to YouTube: the end screen of
// suggested videos, and the "Watch on YouTube" error screen.

interface YTPlayer {
  destroy(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  playVideo(): void;
}
interface YTNamespace {
  Player: new (el: HTMLElement, options: object) => YTPlayer;
}
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const YT_ENDED = 0;
const YT_PLAYING = 1;
const YT_API_TIMEOUT_MS = 10_000;
let ytApi: Promise<YTNamespace> | null = null;

/** YouTube's player API, loaded once; rejects when it cannot load (offline, blocked). */
function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  ytApi ??= new Promise<YTNamespace>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (window.YT?.Player) resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      ytApi = null;
      script.remove();
      reject(new Error('YouTube player API did not load'));
    };
    document.head.appendChild(script);
  });
  return Promise.race([
    ytApi,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('YouTube player API timed out')), YT_API_TIMEOUT_MS)),
  ]);
}

type PlayerStatus = 'loading' | 'playing' | 'ended' | 'error';

/**
 * The video over the page, playing here. When it ends, "Watch again" and the
 * next highlight cover YouTube's end screen; a video that cannot play shows a
 * message (and is dropped from the list) instead of YouTube's error screen.
 * Esc or ✕ closes it.
 */
function Player({ item, next, onNext, onUnplayable, onClose }: {
  item: Highlight;
  next: Highlight | null;
  onNext: (h: Highlight) => void;
  onUnplayable: (id: string) => void;
  onClose: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const [status, setStatus] = useState<PlayerStatus>('loading');
  // The player API could not load: a plain embed instead.
  const [plain, setPlain] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    loadYouTubeApi().then((YT) => {
      if (cancelled || !host.current) return;
      // Our own iframe, bound to the API below: the site's page-wide
      // no-referrer policy (needed by the stream CDNs) would otherwise apply to
      // an iframe the API makes, and YouTube refuses to play embeds that send
      // no referrer. This one sends the site's origin only.
      const el = document.createElement('iframe');
      const params = new URLSearchParams({
        enablejsapi: '1', autoplay: '1', rel: '0', playsinline: '1', iv_load_policy: '3', origin: window.location.origin,
      });
      el.src = `${item.embedUrl}?${params}`;
      el.referrerPolicy = 'strict-origin-when-cross-origin';
      el.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      el.allowFullscreen = true;
      el.title = item.title;
      el.style.border = '0';
      host.current.replaceChildren(el);
      player.current = new YT.Player(el, {
        events: {
          onStateChange: (e: { data: number }) => {
            if (e.data === YT_ENDED) setStatus('ended');
            else if (e.data === YT_PLAYING) setStatus('playing');
          },
          onError: () => {
            setStatus('error');
            onUnplayable(item.id);
          },
        },
      });
    }).catch(() => { if (!cancelled) setPlain(true); });
    return () => {
      cancelled = true;
      player.current?.destroy();
      player.current = null;
    };
  }, [item.id, onUnplayable]);

  const replay = () => {
    player.current?.seekTo(0, true);
    player.current?.playVideo();
    setStatus('playing');
  };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={item.title} className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-8 animate-fade-in">
      <div className="absolute inset-0 bg-black/85 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div className="relative w-full max-w-5xl">
        <div className="flex items-start gap-3 mb-3">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-xs text-white/55">
              <LeagueBadge logo={item.logo} country="International" size="sm" />
              <span className="font-bold text-brand-300">{item.competition}</span>
              <span>·</span>
              <span>{item.channel}</span>
            </p>
            <h2 className="mt-1.5 text-base sm:text-lg font-extrabold leading-snug">{item.title}</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-2 -mr-2 rounded-full text-white/70 hover:text-white hover:bg-white/10 transition-colors">
            <X size={22} />
          </button>
        </div>
        <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-black ring-1 ring-white/10 shadow-2xl">
          {plain ? (
            <iframe
              src={`${item.embedUrl}?autoplay=1&rel=0&playsinline=1&iv_load_policy=3`}
              title={item.title}
              className="w-full h-full"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          ) : (
            <div ref={host} className="w-full h-full [&>iframe]:w-full [&>iframe]:h-full" />
          )}
          {status === 'ended' && (
            <div className="absolute inset-0 bg-black/90 flex flex-col items-center justify-center gap-5 p-4 animate-fade-in">
              <button onClick={replay} className="btn-ghost inline-flex items-center gap-2 px-4 py-2 text-sm">
                <RotateCcw size={16} /> Watch again
              </button>
              {next && <UpNext item={next} onPlay={() => onNext(next)} large />}
            </div>
          )}
          {status === 'error' && (
            <div className="absolute inset-0 bg-pitch-900 flex flex-col items-center justify-center gap-3 p-6 text-center animate-fade-in">
              <AlertTriangle size={30} className="text-white/50" />
              <p className="font-bold text-white/80">This highlight can't be played right now</p>
              <p className="text-sm text-white/60 max-w-sm">It may have been removed by its owner. Try another one.</p>
              <div className="flex gap-2 mt-2">
                {next && (
                  <button onClick={() => onNext(next)} className="btn-primary inline-flex items-center gap-1.5 text-sm">
                    <SkipForward size={15} /> Next highlight
                  </button>
                )}
                <button onClick={onClose} className="btn-ghost text-sm px-4 py-1.5">Close</button>
              </div>
            </div>
          )}
        </div>
        {next && status !== 'ended' && (
          <div className="mt-3">
            <UpNext item={next} onPlay={() => onNext(next)} />
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** The next highlight in the list, under the player or over its end screen. */
function UpNext({ item, onPlay, large = false }: { item: Highlight; onPlay: () => void; large?: boolean }) {
  return (
    <button
      onClick={onPlay}
      className={`group flex items-center gap-3 text-left rounded-xl bg-white/[0.04] ring-1 ring-white/10 hover:bg-white/[0.08] transition-colors p-2 pr-4 ${large ? 'w-full max-w-md' : 'w-full sm:w-auto sm:max-w-lg'}`}
    >
      <span className={`relative shrink-0 aspect-video rounded-lg overflow-hidden bg-pitch-700 ${large ? 'w-32' : 'w-24'}`}>
        <Thumbnail item={item} />
        <span className="absolute inset-0 flex items-center justify-center bg-black/30 group-hover:bg-black/10 transition-colors">
          <Play size={16} className="text-white" fill="currentColor" />
        </span>
      </span>
      <span className="min-w-0">
        <span className="block text-[10px] font-extrabold uppercase tracking-wider text-brand-300">Up next</span>
        <span className="block text-sm font-bold leading-snug line-clamp-2 text-white/85 group-hover:text-white">{item.title}</span>
      </span>
    </button>
  );
}

function HighlightsSkeleton() {
  return (
    <SkeletonGroup label="Loading highlights">
      <Skeleton className="h-5 w-28 mb-3" />
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="card overflow-hidden hover:border-white/5">
            <Skeleton className="w-full aspect-video rounded-none" />
            <div className="p-3.5 space-y-2"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-28 mt-3" /></div>
          </div>
        ))}
      </div>
    </SkeletonGroup>
  );
}

export default function Highlights() {
  usePageSeo('/highlights');
  const [data, setData] = useState<{ competitions: string[]; items: Highlight[] } | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [competition, setCompetition] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [playing, setPlaying] = useState<Highlight | null>(null);
  // Videos that failed to play this visit, dropped from the list.
  const [unplayable, setUnplayable] = useState<ReadonlySet<string>>(() => new Set());
  const closePlayer = useCallback(() => setPlaying(null), []);
  const markUnplayable = useCallback((id: string) => setUnplayable((s) => new Set(s).add(id)), []);
  const needle = q.trim().toLowerCase();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchHighlights());
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const items = useMemo(
    () => (data?.items ?? []).filter((h) =>
      // The one playing stays until the player closes, so "Up next" keeps its place.
      (!unplayable.has(h.id) || h.id === playing?.id) &&
      (!competition || h.competition === competition) &&
      (!needle || h.title.toLowerCase().includes(needle) || h.competition.toLowerCase().includes(needle))),
    [data, competition, needle, unplayable, playing],
  );
  const next = playing ? items[items.indexOf(playing) + 1] ?? null : null;
  // Competitions with the most highlights first; each chip carries its logo.
  const competitions = useMemo(() => {
    const count = new Map<string, { n: number; logo: string }>();
    for (const h of data?.items ?? []) count.set(h.competition, { n: (count.get(h.competition)?.n ?? 0) + 1, logo: h.logo });
    return [...count].sort((a, b) => b[1].n - a[1].n);
  }, [data]);
  const days = useMemo(() => {
    const out: { label: string; items: Highlight[] }[] = [];
    for (const h of items) {
      const label = dayLabel(h.publishedAt);
      if (out.at(-1)?.label === label) out.at(-1)!.items.push(h);
      else out.push({ label, items: [h] });
    }
    return out;
  }, [items]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <div className="flex items-end justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl sm:text-4xl font-extrabold">
            Match <span className="wordmark-accent">Highlights</span>
          </h1>
          <p className="text-sm text-white/60 mt-1">Every goal from the last seven days, from the official channels.</p>
        </div>
        <button onClick={() => void load()} disabled={loading} aria-label="Refresh highlights" className="btn-ghost px-3 py-2 shrink-0 disabled:opacity-40">
          <RefreshCw size={16} className={loading && data ? 'animate-spin' : ''} />
        </button>
      </div>

      {data && data.items.length > 0 && (
        <div className="flex flex-col sm:flex-row gap-3 sm:items-center mb-6">
          <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1">
            <button onClick={() => setCompetition(null)} aria-pressed={!competition} className={chip(!competition)}>All</button>
            {competitions.map(([name, { logo }]) => (
              <button key={name} onClick={() => setCompetition(name)} aria-pressed={competition === name} className={chip(competition === name)}>
                {logo && <img src={logo} alt="" className="w-4 h-4 object-contain rounded-sm bg-white p-px" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
                {name}
              </button>
            ))}
          </div>
          <div className="relative sm:ml-auto sm:w-64 shrink-0">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/55" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search teams…"
              aria-label="Search highlights"
              className="input pl-9 pr-8 py-2 bg-pitch-800 text-sm"
            />
            {q && (
              <button onClick={() => setQ('')} aria-label="Clear" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-white/60 hover:text-white">
                <X size={14} />
              </button>
            )}
          </div>
        </div>
      )}

      {loading && !data && <HighlightsSkeleton />}

      {!loading && error && !data && (
        <div className="card p-10 text-center">
          <Clapperboard size={30} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">Highlights could not be loaded</p>
          <p className="text-sm text-white/55 mt-1.5">Check your connection and try again.</p>
          <button onClick={() => void load()} className="btn-primary text-sm mt-5">Try again</button>
        </div>
      )}

      {data && data.items.length === 0 && (
        <div className="card p-10 text-center">
          <Clapperboard size={30} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">No highlights yet</p>
          <p className="text-sm text-white/55 mt-1.5">They appear here shortly after each match ends.</p>
        </div>
      )}

      {data && data.items.length > 0 && items.length === 0 && (
        <div className="card p-8 text-center">
          <SearchX size={28} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">No highlights match “{q.trim()}”</p>
          <button onClick={() => { setQ(''); setCompetition(null); }} className="btn-ghost text-sm mt-4 px-4 py-1.5">Show all highlights</button>
        </div>
      )}

      {days.map((day) => (
        <section key={day.label} className="mb-8">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-white/50 mb-3">
            {day.label} <span className="text-white/50 font-bold">· {day.items.length}</span>
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {day.items.map((h) => <HighlightCard key={h.id} item={h} onPlay={() => setPlaying(h)} />)}
          </div>
        </section>
      ))}

      {playing && (
        <Player key={playing.id} item={playing} next={next} onNext={setPlaying} onUnplayable={markUnplayable} onClose={closePlayer} />
      )}
    </div>
  );
}
