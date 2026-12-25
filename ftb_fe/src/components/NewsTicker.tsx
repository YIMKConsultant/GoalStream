import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Maximize2 } from 'lucide-react';
import { fetchNews } from '../lib/api.js';
import BreakingNews from './BreakingNews.js';
import type { NewsItem } from '../types.js';

/**
 * The breaking-news bar under the top bar: the newest headlines scrolling
 * right to left, each opening its story on /news/:id. Hovering or focusing it
 * pauses the scroll; with reduced motion it stands still and scrolls by hand.
 * The button at its end opens the headlines full screen (BreakingNews).
 * The bar holds its place from the first paint, so the page below does not
 * jump when the headlines arrive; it is removed only if news cannot load.
 */

const COUNT = 15;
const REFRESH_MS = 5 * 60 * 1000;
const PX_PER_SECOND = 70;

// Shared by every bar on the page (the shell's and the sign-in pages'), so
// moving between them shows the headlines at once instead of fetching again.
let cached: { at: number; items: NewsItem[] } | null = null;

function Headlines({ items, hidden = false }: { items: NewsItem[]; hidden?: boolean }) {
  return (
    <ul className={`flex shrink-0 items-center ${hidden ? 'motion-reduce:hidden' : ''}`} aria-hidden={hidden || undefined}>
      {items.map((n) => (
        <li key={n.id} className="flex items-center shrink-0">
          <Link
            to={`/news/${n.id}`}
            tabIndex={hidden ? -1 : undefined}
            className="group flex items-center gap-2 px-4 min-h-6 py-1 text-[13px] whitespace-nowrap"
          >
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-brand-300/80">{n.source}</span>
            <span className="font-semibold text-white/85 group-hover:text-white group-hover:underline underline-offset-2">{n.title}</span>
          </Link>
          <span className="w-1 h-1 rounded-full bg-white/25" />
        </li>
      ))}
    </ul>
  );
}

export default function NewsTicker() {
  const [items, setItems] = useState<NewsItem[]>(cached?.items ?? []);
  const [failed, setFailed] = useState(false);
  const [duration, setDuration] = useState(60);
  const [fullscreen, setFullscreen] = useState(false);
  const closeFullscreen = useCallback(() => setFullscreen(false), []);
  const track = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      if (document.visibilityState !== 'visible' || (cached && Date.now() - cached.at < REFRESH_MS / 2)) return;
      fetchNews({ limit: COUNT, brief: true })
        .then((d) => {
          cached = { at: Date.now(), items: d.items };
          if (!cancelled) setItems(d.items);
        })
        .catch(() => { if (!cancelled) setFailed(true); /* the last headlines stay, if any */ });
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, []);

  // One copy of the headlines crosses at a steady reading speed, however many there are.
  useLayoutEffect(() => {
    const width = track.current ? track.current.scrollWidth / 2 : 0;
    if (width) setDuration(Math.max(20, width / PX_PER_SECOND));
  }, [items]);

  if (!items.length && failed) return null;

  return (
    <section aria-label="Breaking news" className="flex items-stretch h-9 bg-pitch-800 border-b border-white/8 overflow-hidden">
      <Link
        to="/news"
        className="relative z-10 flex items-center gap-2 pl-4 pr-3 shrink-0 bg-red-600 text-white text-[11px] font-extrabold uppercase tracking-wider hover:bg-red-500 transition-colors"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
        Breaking
        {/* The slanted edge the headlines slide out from under. */}
        <span className="absolute top-0 -right-3 h-full w-3 bg-inherit [clip-path:polygon(0_0,100%_50%,0_100%)]" />
      </Link>
      <div className="relative flex-1 min-w-0 overflow-hidden motion-reduce:overflow-x-auto no-scrollbar [mask-image:linear-gradient(90deg,transparent,#000_24px,#000_calc(100%-32px),transparent)]">
        <div
          ref={track}
          className="flex h-full w-max items-center animate-ticker motion-reduce:animate-none hover:[animation-play-state:paused] focus-within:[animation-play-state:paused]"
          style={{ animationDuration: `${duration}s` }}
        >
          <Headlines items={items} />
          <Headlines items={items} hidden />
        </div>
      </div>
      {items.length > 0 && <button
        onClick={() => setFullscreen(true)}
        aria-label="Breaking news full screen"
        title="Full screen"
        className="flex items-center justify-center w-10 shrink-0 border-l border-white/8 text-white/55 hover:text-white hover:bg-white/5 transition-colors"
      >
        <Maximize2 size={15} />
      </button>}
      {fullscreen && <BreakingNews items={items} onClose={closeFullscreen} />}
    </section>
  );
}
