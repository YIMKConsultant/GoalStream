import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Newspaper, RefreshCw, Search, SearchX, X } from 'lucide-react';
import { fetchNews } from '../lib/api.js';
import { ago } from '../lib/ago.js';
import { Skeleton, SkeletonGroup } from '../components/Skeleton.js';
import type { NewsItem } from '../types.js';
import { usePageSeo } from '../lib/seo.js';

/**
 * Football news — headlines gathered by the server from public RSS feeds
 * (BBC Sport, The Guardian, ESPN, Sky Sports by default; see NEWS_FEEDS).
 * Each card opens the story on GoalStream's own story page (/news/:id), which
 * links on to the original article.
 */

const chip = (on: boolean) =>
  'rounded-lg px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors ' +
  (on ? 'text-brand-300 bg-brand-400/15 ring-1 ring-brand-400/40' : 'text-white/55 hover:text-white bg-white/[0.04] ring-1 ring-white/10');

/** Shown when a story has no picture, or its picture fails to load. */
function NoImage({ className = '' }: { className?: string }) {
  return (
    <div className={`flex items-center justify-center bg-gradient-to-br from-pitch-700 to-pitch-900 ${className}`}>
      <Newspaper size={28} className="text-white/10" />
    </div>
  );
}

/** `priority`: the page's main picture (its LCP) — fetched at once, never lazily. */
export function Picture({ src, className, priority = false }: { src: string | null; className: string; priority?: boolean }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <NoImage className={className} />;
  return (
    <img
      src={src}
      alt=""
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className={`object-cover ${className}`}
    />
  );
}

export function Meta({ item }: { item: NewsItem }) {
  return (
    <p className="flex items-center gap-1.5 text-[11px] text-white/60">
      <span className="font-bold text-brand-300/90">{item.source}</span>
      {item.publishedAt && <><span>·</span><time dateTime={item.publishedAt}>{ago(item.publishedAt)}</time></>}
    </p>
  );
}

function LeadStory({ item }: { item: NewsItem }) {
  return (
    <Link to={`/news/${item.id}`} className="card group grid md:grid-cols-[1.4fr_1fr] overflow-hidden mb-6">
      <Picture src={item.image} priority className="w-full aspect-video md:aspect-auto md:h-full md:min-h-[260px]" />
      <div className="p-5 sm:p-6 flex flex-col">
        <Meta item={item} />
        <h2 className="text-xl sm:text-2xl font-extrabold mt-2 leading-snug group-hover:text-brand-300 transition-colors">{item.title}</h2>
        {item.summary && <p className="text-sm text-white/55 mt-3 line-clamp-4">{item.summary}</p>}
        <span className="mt-auto pt-4 text-sm text-brand-300 flex items-center gap-1.5">
          Read story <ChevronRight size={14} />
        </span>
      </div>
    </Link>
  );
}

function StoryCard({ item }: { item: NewsItem }) {
  return (
    <Link to={`/news/${item.id}`} className="card group flex flex-col overflow-hidden">
      <Picture src={item.image} className="w-full aspect-video" />
      <div className="p-4 flex flex-col flex-1">
        <Meta item={item} />
        <h3 className="font-bold mt-1.5 leading-snug line-clamp-3 group-hover:text-brand-300 transition-colors">{item.title}</h3>
        {item.summary && <p className="text-xs text-white/60 mt-2 line-clamp-3">{item.summary}</p>}
      </div>
    </Link>
  );
}

function NewsSkeleton() {
  return (
    <SkeletonGroup label="Loading news">
      <div className="card grid md:grid-cols-[1.4fr_1fr] overflow-hidden mb-6 hover:border-white/5">
        <Skeleton className="w-full aspect-video md:aspect-auto md:min-h-[260px] rounded-none" />
        <div className="p-6 space-y-3"><Skeleton className="h-3 w-32" /><Skeleton className="h-6 w-full" /><Skeleton className="h-6 w-3/4" /><Skeleton className="h-3 w-full mt-4" /><Skeleton className="h-3 w-5/6" /></div>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="card overflow-hidden hover:border-white/5">
            <Skeleton className="w-full aspect-video rounded-none" />
            <div className="p-4 space-y-2"><Skeleton className="h-3 w-24" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-2/3" /></div>
          </div>
        ))}
      </div>
    </SkeletonGroup>
  );
}

export default function News() {
  usePageSeo('/news');
  const [data, setData] = useState<{ sources: string[]; items: NewsItem[] } | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [source, setSource] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchNews());
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const items = useMemo(
    () => (data?.items ?? []).filter((n) =>
      (!source || n.source === source) &&
      (!needle || n.title.toLowerCase().includes(needle) || n.summary.toLowerCase().includes(needle))),
    [data, source, needle],
  );
  // The lead story is the newest one with a picture, when nothing is filtered by search.
  const leadIndex = needle ? -1 : items.findIndex((n) => n.image);
  const lead = leadIndex >= 0 ? items[leadIndex] : null;
  const rest = lead ? items.filter((_, i) => i !== leadIndex) : items;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <div className="flex items-end justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl sm:text-4xl font-extrabold">
            Football <span className="wordmark-accent">News</span>
          </h1>
          <p className="text-sm text-white/60 mt-1">The latest headlines from around the game.</p>
        </div>
        <button onClick={() => void load()} disabled={loading} aria-label="Refresh news" className="btn-ghost px-3 py-2 shrink-0 disabled:opacity-40">
          <RefreshCw size={16} className={loading && data ? 'animate-spin' : ''} />
        </button>
      </div>

      {data && data.items.length > 0 && (
        <div className="flex flex-col sm:flex-row gap-3 sm:items-center mb-6">
          <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1">
            <button onClick={() => setSource(null)} aria-pressed={!source} className={chip(!source)}>All</button>
            {data.sources.map((s) => (
              <button key={s} onClick={() => setSource(s)} aria-pressed={source === s} className={chip(source === s)}>{s}</button>
            ))}
          </div>
          <div className="relative sm:ml-auto sm:w-64">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/55" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search headlines…"
              aria-label="Search headlines"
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

      {loading && !data && <NewsSkeleton />}

      {!loading && error && !data && (
        <div className="card p-10 text-center">
          <Newspaper size={30} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">News could not be loaded</p>
          <p className="text-sm text-white/55 mt-1.5">Check your connection and try again.</p>
          <button onClick={() => void load()} className="btn-primary text-sm mt-5">Try again</button>
        </div>
      )}

      {data && data.items.length === 0 && (
        <div className="card p-10 text-center">
          <Newspaper size={30} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">No headlines right now</p>
          <p className="text-sm text-white/55 mt-1.5">Please check back in a few minutes.</p>
        </div>
      )}

      {data && data.items.length > 0 && items.length === 0 && (
        <div className="card p-8 text-center">
          <SearchX size={28} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">No headlines match “{q.trim()}”</p>
          <button onClick={() => { setQ(''); setSource(null); }} className="btn-ghost text-sm mt-4 px-4 py-1.5">Show all news</button>
        </div>
      )}

      {lead && <LeadStory item={lead} />}
      {rest.length > 0 && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {rest.map((n) => <StoryCard key={n.id} item={n} />)}
        </div>
      )}
    </div>
  );
}
