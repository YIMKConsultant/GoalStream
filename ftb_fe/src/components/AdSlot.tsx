import React, { useEffect, useId, useRef, useState } from 'react';
import { useAds } from '../context/AdsContext.js';
import { reportImpression, showPlaceholders, type Placement } from '../lib/ads.js';

/**
 * One ad slot. Shows one of the campaigns running in this placement —
 * banner 320×50, leaderboard 728×90 or rectangle 300×250 — or nothing at all
 * when none is running, so an empty slot leaves no gap. With several
 * campaigns, the slot switches between them at random every ROTATE_MS,
 * weighted by priority (see AdsContext); each new ad is its own impression.
 *
 * A campaign is shown at most once per page (see AdsContext): a slot whose
 * campaign is already on the page takes the next one, or shows nothing. The
 * space is reserved at the slot's shape so the page does not jump when the
 * image arrives, and the banner shrinks to fit narrow screens. Leaderboards
 * (728×90) are shown only from 768px wide — squeezed onto a phone they would
 * be unreadable; the every-page banner covers phones.
 *
 * An impression is reported once the ad has been at least half on screen
 * for a second. A click goes through our server, which counts it and sends
 * the visitor on to the advertiser in a new tab.
 *
 * `live_match` is the exception: one slot per live match card, so its
 * campaigns take turns down the list by `index` (and may repeat) — every
 * match carries an ad however many campaigns are booked. The order is
 * reshuffled on every rotation.
 *
 * Never place one over the video player or inside a control.
 */
export default function AdSlot({ placement, index = 0, className = '' }: {
  placement: Placement;
  /** live_match only: the card's position, which campaign it shows. */
  index?: number;
  className?: string;
}) {
  const { ads, ordered, placements, claim, release, rebalance } = useAds();
  const id = useId();
  const rotating = placement === 'live_match';
  const list = ads[placement] ?? [];
  const order = ordered[placement] ?? list;
  const { ad, evicted } = rotating
    ? { ad: order.length ? order[index % order.length] : null, evicted: false }
    : claim(id, placement);
  // Fetch the other banners now, so switching to one never shows an empty box.
  useEffect(() => {
    if (list.length < 2) return;
    for (const a of list) { const img = new Image(); img.decoding = 'async'; img.src = a.image_url; }
  }, [list]);
  useEffect(() => () => release(id), [id, release]);
  // This slot took its campaign from a site-wide slot, which now picks again.
  useEffect(() => { if (evicted) rebalance(); }, [evicted, rebalance]);
  const slot = placements.find((p) => p.id === placement);
  const wideOnly = slot?.format === 'leaderboard' ? 'hidden md:flex' : 'flex';
  const [broken, setBroken] = useState<number | null>(null);
  const ref = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!ad || !el || typeof IntersectionObserver === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let done = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (done) return;
      if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
        timer ??= setTimeout(() => {
          done = true;
          reportImpression(ad.id, placement);
          observer.disconnect();
        }, 1000);
      } else if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }, { threshold: [0, 0.5, 1] });
    observer.observe(el);
    return () => { observer.disconnect(); if (timer) clearTimeout(timer); };
  }, [ad?.id, placement]);

  if (!ad || broken === ad.id) {
    if (!showPlaceholders || !slot) return null;
    return (
      <div className={`${wideOnly} justify-center ${className}`}>
        <div
          className="w-full flex items-center justify-center rounded-lg border border-dashed border-white/20 text-[11px] text-white/55 font-mono"
          style={{ maxWidth: slot.width, aspectRatio: `${slot.width} / ${slot.height}` }}
        >
          ad · {placement} · {slot.width}×{slot.height}
        </div>
      </div>
    );
  }

  const label = ad.advertiser ? `${ad.advertiser}: ${ad.title}` : ad.title;
  return (
    <aside aria-label="Advertisement" className={`${wideOnly} justify-center ${className}`}>
      <div className="w-full" style={{ maxWidth: ad.width }}>
        <a
          ref={ref}
          href={ad.click_url}
          target="_blank"
          rel="sponsored noopener noreferrer nofollow"
          title={label}
          className="relative block overflow-hidden rounded-lg bg-white/5 ring-1 ring-white/10 hover:ring-white/25 transition-shadow"
          style={{ aspectRatio: `${ad.width} / ${ad.height}` }}
        >
          <img
            src={ad.image_url}
            alt={label}
            width={ad.width}
            height={ad.height}
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setBroken(ad.id)}
            className="block w-full h-full object-cover"
          />
          <span className="absolute top-1 left-1 rounded bg-black/60 px-1 py-px text-[9px] font-bold uppercase tracking-wider text-white/90 leading-tight pointer-events-none">
            Ad
          </span>
        </a>
      </div>
    </aside>
  );
}
