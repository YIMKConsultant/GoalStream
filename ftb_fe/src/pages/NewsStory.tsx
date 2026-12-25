import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Newspaper } from 'lucide-react';
import { fetchNews } from '../lib/api.js';
import { Skeleton, SkeletonGroup } from '../components/Skeleton.js';
import { Meta, Picture } from './News.js';
import { ago } from '../lib/ago.js';
import { clip, useSeo } from '../lib/seo.js';
import type { NewsItem } from '../types.js';

/**
 * One news story, read on GoalStream: picture, headline, source, time and an
 * excerpt of the story, then a button to the full article on the publisher's
 * site (a new tab) and more headlines.
 */

function MoreCard({ item }: { item: NewsItem }) {
  return (
    <Link to={`/news/${item.id}`} className="card group flex gap-3 p-3 overflow-hidden">
      <Picture src={item.image} className="w-28 h-20 rounded-lg shrink-0" />
      <div className="min-w-0">
        <Meta item={item} />
        <h3 className="text-sm font-bold mt-1 leading-snug line-clamp-3 group-hover:text-brand-300 transition-colors">{item.title}</h3>
      </div>
    </Link>
  );
}

export default function NewsStory() {
  const { id = '' } = useParams();
  const [items, setItems] = useState<NewsItem[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchNews()
      .then((d) => { if (!cancelled) setItems(d.items); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);

  const item = useMemo(() => items?.find((n) => n.id === id) ?? null, [items, id]);
  // Same source first, then the newest of the rest.
  const more = useMemo(() => {
    if (!items || !item) return [];
    const others = items.filter((n) => n.id !== item.id);
    return [...others.filter((n) => n.source === item.source).slice(0, 4), ...others.filter((n) => n.source !== item.source)].slice(0, 8);
  }, [items, item]);

  useEffect(() => {
    if (item) window.scrollTo({ top: 0 });
  }, [item]);

  // An excerpt of another publisher's story that leaves the list after a
  // while: followed for its links, kept out of the index (the original is
  // the page to rank).
  useSeo(!items && !failed ? null : {
    title: item ? `${item.title} — GoalStream` : 'Story not available — GoalStream',
    description: item ? clip(item.summary || item.body || `Football news from ${item.source}.`) : 'This story is no longer in the GoalStream news list.',
    noindex: true,
  });

  const paragraphs = (item?.body || item?.summary || '').split(/\n{2,}/).filter(Boolean);

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <Link to="/news" className="inline-flex items-center gap-1.5 text-sm text-white/50 hover:text-white mb-5">
        <ArrowLeft size={15} /> All news
      </Link>

      {!items && !failed && (
        <SkeletonGroup label="Loading story">
          <Skeleton className="w-full aspect-video rounded-2xl mb-5" />
          <Skeleton className="h-3 w-40 mb-3" />
          <Skeleton className="h-7 w-full mb-2" />
          <Skeleton className="h-7 w-2/3 mb-6" />
          <Skeleton className="h-3 w-full mb-2" />
          <Skeleton className="h-3 w-5/6" />
        </SkeletonGroup>
      )}

      {(failed || (items && !item)) && (
        <div className="card p-10 text-center">
          <Newspaper size={30} className="mx-auto text-white/15 mb-3" />
          <p className="font-bold text-white/70">{failed ? 'The story could not be loaded' : 'This story is no longer available'}</p>
          <p className="text-sm text-white/55 mt-1.5">{failed ? 'Check your connection and try again.' : 'Older stories leave the news list after a while.'}</p>
          <Link to="/news" className="btn-primary text-sm mt-5 inline-block">Latest news</Link>
        </div>
      )}

      {item && (
        <article>
          {item.image && <Picture src={item.image} priority className="w-full aspect-video rounded-2xl mb-5" />}
          <p className="flex items-center gap-1.5 text-xs text-white/60">
            <span className="font-bold text-brand-300/90">{item.source}</span>
            {item.publishedAt && (
              <>
                <span>·</span>
                <time dateTime={item.publishedAt} title={new Date(item.publishedAt).toLocaleString()}>{ago(item.publishedAt)}</time>
              </>
            )}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold leading-tight mt-2">{item.title}</h1>
          <div className="mt-5 space-y-4 text-[15px] sm:text-base leading-relaxed text-white/75">
            {paragraphs.map((p, i) => <p key={i} className={i === 0 ? 'text-white/90 font-medium' : ''}>{p}</p>)}
          </div>
          <div className="mt-7 pt-5 border-t border-white/8 flex flex-col sm:flex-row sm:items-center gap-3">
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary inline-flex items-center justify-center gap-2"
            >
              Read the original article <ExternalLink size={16} />
            </a>
            <p className="text-xs text-white/60">The full story on {item.source}.</p>
          </div>
        </article>
      )}

      {more.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-extrabold mb-3">More news</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            {more.map((n) => <MoreCard key={n.id} item={n} />)}
          </div>
        </section>
      )}
    </div>
  );
}
