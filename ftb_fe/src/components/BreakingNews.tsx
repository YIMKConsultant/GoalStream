import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Minimize2, Newspaper, Pause, Play } from 'lucide-react';
import { ago } from '../lib/ago.js';
import type { NewsItem } from '../types.js';

/**
 * The breaking-news bar, full screen: one headline at a time over its
 * picture, moving on every few seconds. Arrows, swipes and the keyboard
 * (← → Space Esc) step through it; "Read story" opens /news/:id.
 *
 * The browser's real full screen is asked for when it can be (not on iPhone
 * Safari, which only allows it for video); otherwise this simply covers the
 * window. Leaving the browser's full screen closes it as well.
 */

const SLIDE_MS = 8000;
const SWIPE_PX = 50;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default function BreakingNews({ items: given, start = 0, onClose }: {
  items: NewsItem[];
  start?: number;
  onClose: () => void;
}) {
  // The headlines as they were when it opened; the bar refreshing meanwhile does not reshuffle them.
  const [items] = useState(given);
  const navigate = useNavigate();
  const root = useRef<HTMLDivElement>(null);
  const swipeFrom = useRef<number | null>(null);
  const [index, setIndex] = useState(start % items.length);
  // With reduced motion asked for, headlines change only by hand.
  const [auto] = useState(() => !prefersReducedMotion());
  const [paused, setPaused] = useState(false);
  const count = items.length;
  const item = items[index];

  const step = useCallback((by: number) => setIndex((i) => (i + by + count) % count), [count]);

  const close = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    onClose();
  }, [onClose]);

  // Enter the browser's full screen; leaving it (Esc, F11, the browser's own
  // controls) closes the view too. The page behind does not scroll meanwhile.
  useEffect(() => {
    const el = root.current;
    el?.requestFullscreen?.().catch(() => { /* covers the window instead */ });
    const onChange = () => { if (!document.fullscreenElement) onClose(); };
    document.addEventListener('fullscreenchange', onChange);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    el?.focus();
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === ' ') { e.preventDefault(); setPaused((p) => !p); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, step]);

  const read = () => {
    close();
    navigate(`/news/${item.id}`);
  };

  return createPortal(
    <div
      ref={root}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Breaking news, full screen"
      className="fixed inset-0 z-[70] bg-ink-950 text-white overflow-hidden outline-none select-none animate-fade-in"
      onPointerDown={(e) => { swipeFrom.current = e.clientX; }}
      onPointerUp={(e) => {
        const from = swipeFrom.current;
        swipeFrom.current = null;
        if (from !== null && Math.abs(e.clientX - from) > SWIPE_PX) step(e.clientX < from ? 1 : -1);
      }}
    >
      {/* Pictures cross-fade; only this one and its neighbours are loaded. */}
      {items.map((n, i) => {
        const near = i === index || i === (index + 1) % count || i === (index - 1 + count) % count;
        return (
          <div key={n.id} aria-hidden={i !== index} className={`absolute inset-0 transition-opacity duration-700 ${i === index ? 'opacity-100' : 'opacity-0'}`}>
            {n.image && near ? (
              <img src={n.image} alt="" referrerPolicy="no-referrer" draggable={false} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-pitch-700 to-ink-950">
                <Newspaper size={64} className="text-white/10" />
              </div>
            )}
          </div>
        );
      })}
      <div className="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/55 to-ink-950/30" />

      {/* Time to the next headline: restarts with each one, holds while paused. */}
      {auto && (
        <div className="absolute top-0 inset-x-0 h-1 bg-white/10">
          <div
            key={index}
            className="h-full bg-red-500 origin-left animate-grow"
            style={{ animationDuration: `${SLIDE_MS}ms`, animationPlayState: paused ? 'paused' : 'running' }}
            onAnimationEnd={() => step(1)}
          />
        </div>
      )}

      <div className="absolute top-0 inset-x-0 flex items-center gap-3 px-4 sm:px-8 pt-[calc(var(--safe-top)+1.25rem)]">
        <span className="flex items-center gap-2 bg-red-600 text-[11px] sm:text-xs font-extrabold uppercase tracking-wider px-3 py-1.5 rounded">
          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" /> Breaking news
        </span>
        <span className="text-sm text-white/60 tabular-nums">{index + 1} / {count}</span>
        <div className="ml-auto flex items-center gap-1">
          {auto && (
            <button
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Play' : 'Pause'}
              className="p-2.5 rounded-full text-white/80 hover:text-white hover:bg-white/10 transition-colors"
            >
              {paused ? <Play size={20} /> : <Pause size={20} />}
            </button>
          )}
          <button
            onClick={close}
            aria-label="Exit full screen"
            title="Exit full screen (Esc)"
            className="p-2.5 rounded-full text-white/80 hover:text-white hover:bg-white/10 transition-colors"
          >
            <Minimize2 size={20} />
          </button>
        </div>
      </div>

      <button
        onClick={() => step(-1)}
        aria-label="Previous headline"
        className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-black/30 hover:bg-black/55 text-white/80 hover:text-white transition-colors"
      >
        <ChevronLeft size={28} />
      </button>
      <button
        onClick={() => step(1)}
        aria-label="Next headline"
        className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-black/30 hover:bg-black/55 text-white/80 hover:text-white transition-colors"
      >
        <ChevronRight size={28} />
      </button>

      <div className="absolute bottom-0 inset-x-0 px-4 sm:px-20 pb-[calc(var(--safe-bottom)+2rem)] sm:pb-14">
        <div key={item.id} className="max-w-4xl animate-fade-in" aria-live="polite">
          <p className="flex items-center gap-2 text-sm text-white/60">
            <span className="font-extrabold text-brand-300">{item.source}</span>
            {item.publishedAt && <><span>·</span><time dateTime={item.publishedAt}>{ago(item.publishedAt)}</time></>}
          </p>
          <h2 className="mt-2 text-2xl sm:text-4xl lg:text-5xl font-extrabold leading-tight [text-shadow:0_2px_16px_rgba(0,0,0,.5)]">
            {item.title}
          </h2>
          <button onClick={read} className="btn-primary mt-6 inline-flex items-center gap-1.5">
            Read story <ChevronRight size={16} />
          </button>
        </div>
        <div className="mt-6 flex gap-1.5" role="tablist" aria-label="Headlines">
          {items.map((n, i) => (
            <button
              key={n.id}
              role="tab"
              aria-selected={i === index}
              aria-label={`Headline ${i + 1}`}
              onClick={() => setIndex(i)}
              className={`h-1.5 rounded-full transition-all ${i === index ? 'w-6 bg-white' : 'w-1.5 bg-white/30 hover:bg-white/60'}`}
            />
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
