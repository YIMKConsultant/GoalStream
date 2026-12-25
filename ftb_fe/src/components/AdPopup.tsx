import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { useAds } from '../context/AdsContext.js';
import { AdDeck, reportImpression, type PublicAd } from '../lib/ads.js';

/**
 * The pop-up ad (placement `popup`, 320×480): a campaign shown over the page
 * now and then. Mounted once in the shell (App.tsx), so like every other ad
 * it never appears on the sign-in pages or in /admin, and the server sends
 * nothing to ad-free roles.
 *
 * One per browser every `every_seconds` (Admin → Settings), counted from
 * when the last one was closed, across tabs and reloads. It waits a few seconds into a page, never opens
 * over a playing or full-screen video or a hidden tab (it tries again a
 * little later), and appears only once its image has loaded. Campaigns take
 * turns from a shuffled deck (see AdDeck), so the same one is not shown twice
 * in a row while another is booked.
 *
 * The close button shows after `close_after_seconds`; until then Escape and
 * the backdrop do nothing. Focus stays inside while it is open and returns to
 * where it was afterwards. It closes by itself if its campaign stops being
 * offered (ended, switched off, or the viewer signed in to an ad-free role).
 */

const SHOWN_AT_KEY = 'ftb.adPopup.shownAt';
const LAST_AD_KEY = 'ftb.adPopup.lastAd';
const SETTLE_MS = 4000;      // into a page before it may open
const RETRY_MS = 30_000;     // at most, when a video was playing or the tab was hidden

// Storage can be blocked (private windows, previews): fall back to memory.
const memory = new Map<string, string>();
const read = (key: string) => {
  try { return localStorage.getItem(key) ?? memory.get(key) ?? null; } catch { return memory.get(key) ?? null; }
};
const write = (key: string, value: string) => {
  memory.set(key, value);
  try { localStorage.setItem(key, value); } catch { /* memory only */ }
};
const shownAt = () => Number(read(SHOWN_AT_KEY)) || 0;

// One deck for the visit, picking up after the campaign shown last time.
const deck = new AdDeck(Number(read(LAST_AD_KEY)) || null);

const videoBusy = () =>
  !!document.fullscreenElement || Array.from(document.querySelectorAll('video')).some((v) => !v.paused && !v.ended);

export default function AdPopup() {
  const { ads, popup } = useAds();
  const { pathname } = useLocation();
  const list = ads.popup;
  const [ad, setAd] = useState<PublicAd | null>(null);
  const [wait, setWait] = useState(0);
  const [retry, setRetry] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const everyMs = (popup?.every_seconds ?? (popup?.every_minutes ?? 10) * 60) * 1000;
  const closeAfter = popup?.close_after_seconds ?? 3;
  // The wait for the next one starts when this one is closed.
  const close = () => { write(SHOWN_AT_KEY, String(Date.now())); setAd(null); };

  // Schedule the next pop-up: on each page, once it is due.
  useEffect(() => {
    if (!list?.length || ad) return;
    let alive = true;
    const dueIn = Math.max(retry ? Math.min(RETRY_MS, everyMs) : SETTLE_MS, shownAt() + everyMs - Date.now());
    const timer = setTimeout(() => {
      if (document.visibilityState !== 'visible' || videoBusy()) { setRetry((r) => r + 1); return; }
      if (shownAt() + everyMs > Date.now()) { setRetry((r) => r + 1); return; }   // another tab showed one
      const pick = deck.draw(list);
      if (!pick) return;
      const img = new Image();
      img.onload = () => {
        if (!alive) return;
        if (document.visibilityState !== 'visible' || videoBusy()) { setRetry((r) => r + 1); return; }
        write(SHOWN_AT_KEY, String(Date.now()));
        write(LAST_AD_KEY, String(pick.id));
        setRetry(0);
        setWait(closeAfter);
        setAd(pick);
      };
      // A banner that will not load waits its turn like a shown one, rather than being retried on every page.
      img.onerror = () => write(SHOWN_AT_KEY, String(Date.now()));
      img.src = pick.image_url;
    }, dueIn);
    return () => { alive = false; clearTimeout(timer); };
  }, [list, ad, pathname, retry, everyMs, closeAfter]);

  // Its campaign is no longer offered to this viewer: take it down.
  useEffect(() => {
    if (ad && !list?.some((a) => a.id === ad.id)) close();
  }, [ad, list]);

  // Countdown to the close button.
  useEffect(() => {
    if (!ad || wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [ad, wait]);

  // Counted once it has been on screen for a second.
  useEffect(() => {
    if (!ad) return;
    const timer = setTimeout(() => reportImpression(ad.id, 'popup'), 1000);
    return () => clearTimeout(timer);
  }, [ad]);

  // While open: the page behind neither scrolls nor jumps, focus moves in and comes back after.
  useEffect(() => {
    if (!ad) return;
    const before = document.activeElement as HTMLElement | null;
    const { overflow, paddingRight } = document.body.style;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`;
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
      before?.focus?.();
    };
  }, [ad]);

  // Keyboard: Escape closes once allowed; Tab cycles inside the pop-up.
  useEffect(() => {
    if (!ad) return;
    if (wait <= 0) closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && wait <= 0) { e.preventDefault(); close(); return; }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('a[href], button'));
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      const inside = dialogRef.current.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first || document.activeElement === dialogRef.current)) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && (!inside || document.activeElement === last)) {
        e.preventDefault(); first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ad, wait]);

  if (!ad) return null;
  const label = ad.advertiser ? `${ad.advertiser}: ${ad.title}` : ad.title;
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-sm p-6 motion-safe:animate-fade-in"
      onClick={(e) => { if (e.target === e.currentTarget && wait <= 0) close(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Advertisement: ${label}`}
        tabIndex={-1}
        className="relative outline-none motion-safe:animate-pop-in"
        // As large as the ad, never past the screen edges (dvh: phones' moving address bar).
        style={{ width: `min(${ad.width}px, 100%, calc((100dvh - 96px) * ${ad.width} / ${ad.height}))` }}
      >
        <a
          href={ad.click_url}
          target="_blank"
          rel="sponsored noopener noreferrer nofollow"
          title={label}
          onClick={close}
          className="relative block overflow-hidden rounded-xl bg-pitch-900 ring-1 ring-white/15 shadow-2xl
                     focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
          style={{ aspectRatio: `${ad.width} / ${ad.height}` }}
        >
          <img src={ad.image_url} alt={label} width={ad.width} height={ad.height} draggable={false} className="block w-full h-full object-cover" />
          <span className="absolute top-1.5 left-1.5 rounded bg-black/60 px-1 py-px text-[9px] font-bold uppercase tracking-wider text-white/90 leading-tight pointer-events-none">
            Ad
          </span>
        </a>
        <div className="absolute -top-3 -right-3">
          {wait > 0 ? (
            <span
              role="timer"
              aria-label={`You can close this ad in ${wait} seconds`}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-pitch-900 ring-1 ring-white/20 text-xs font-bold tabular-nums text-white/80 shadow-lg"
            >
              {wait}
            </span>
          ) : (
            <button
              ref={closeRef}
              type="button"
              onClick={close}
              aria-label="Close ad"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-pitch-900 ring-1 ring-white/25 text-white/90 shadow-lg
                         hover:bg-white hover:text-pitch-900 transition-colors
                         focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
