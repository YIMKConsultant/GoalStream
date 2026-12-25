import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext.js';
import {
  AdDeck, EMPTY_CONFIG, ROTATE_MS, fetchAdConfig, shuffleWeighted, type AdConfig, type Placement, type PublicAd,
} from '../lib/ads.js';

/**
 * The ads for this visit, fetched once from our backend and shared by every
 * <AdSlot>. Mounted only around the public pages (App.tsx → Shell), so the
 * sign-in pages and the admin console never load or show an ad.
 *
 * Fetched again when the visitor signs in or out (a paid role may be
 * ad-free) and every few minutes, so new and ended campaigns show up without
 * a reload.
 *
 * Where a placement has more than one campaign, its slots rotate: every
 * ROTATE_MS (while the tab is visible) each slot deals the next ad from its
 * placement's shuffled deck (AdDeck), where every campaign has as many cards
 * as its weight (priority normal 1, high 2, max 4). The decks live as long as
 * the visit, so moving between pages carries on through them too.
 *
 * One campaign is shown at most once per page: each slot claims its ad, and a
 * slot whose campaign is already on the page picks among the others in its
 * placement (or shows nothing). The site-wide slots (top banner, footer) give
 * way to the slots inside the page — pages render their content after their
 * data arrives, so "first to render" would otherwise hand the campaign to the
 * footer. Claims start over on every new page.
 */

/** Site-wide slots, which yield a campaign to the page's own slots. */
const SITE_WIDE: Placement[] = ['page_banner', 'site_footer'];

/** Placements with a slot in every list item, which take turns by index instead of claiming. */
const BY_INDEX: Placement[] = ['live_match'];

const REFRESH_MS = 5 * 60 * 1000;

interface AdsValue extends AdConfig {
  /** BY_INDEX placements (live_match): every campaign, in a fresh order on each rotation. */
  ordered: Partial<Record<Placement, PublicAd[]>>;
  /**
   * The ad this slot shows: the next one from its placement's deck that no
   * other slot on the page shows, kept until the next rotation. `evicted` is set when it was taken from a site-wide slot,
   * which must then pick again (call `rebalance` after rendering).
   */
  claim: (slot: string, placement: Placement) => { ad: PublicAd | null; evicted: boolean };
  release: (slot: string) => void;
  rebalance: () => void;
}

const AdsContext = createContext<AdsValue>({
  ...EMPTY_CONFIG, ordered: {}, claim: () => ({ ad: null, evicted: false }), release: () => {}, rebalance: () => {},
});

export function AdsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [config, setConfig] = useState<AdConfig>(EMPTY_CONFIG);

  // slot id → the ad it shows, for the page being shown.
  const claims = useRef(new Map<string, { ad: number; siteWide: boolean; turn: number }>());
  // Bumped when a site-wide slot loses its ad, so it renders again and re-picks.
  const [round, setRound] = useState(0);
  // Bumped every ROTATE_MS while the tab is visible: every slot picks again.
  const [turn, setTurn] = useState(0);
  // placement → its shuffled deck, for the whole visit.
  const decks = useRef(new Map<Placement, AdDeck>());
  const deckFor = (placement: Placement) => {
    let deck = decks.current.get(placement);
    if (!deck) decks.current.set(placement, (deck = new AdDeck()));
    return deck;
  };
  const claimsFor = useRef(pathname);
  if (claimsFor.current !== pathname) {
    claimsFor.current = pathname;
    claims.current = new Map();
  }

  const claim = useCallback((slot: string, placement: Placement) => {
    const list = config.ads[placement] ?? [];
    const siteWide = SITE_WIDE.includes(placement);
    const others = [...claims.current].filter(([s]) => s !== slot);
    // A page slot only steps around other page slots; a site-wide slot around everyone.
    const taken = new Set(others.filter(([, c]) => siteWide || !c.siteWide).map(([, c]) => c.ad));
    const mine = claims.current.get(slot);
    // Same rotation: keep the ad (if it is still running and free); a new one: deal the next.
    const kept = mine?.turn === turn && !taken.has(mine.ad) ? list.find((a) => a.id === mine.ad) : undefined;
    const ad = kept ?? deckFor(placement).draw(list, (a) => !taken.has(a.id));
    let evicted = false;
    if (ad) {
      for (const [s, c] of others) {
        if (c.siteWide && c.ad === ad.id) { claims.current.delete(s); evicted = true; }
      }
      claims.current.set(slot, { ad: ad.id, siteWide, turn });
    } else {
      claims.current.delete(slot);
    }
    return { ad, evicted };
  }, [config, round, turn]);   // eslint-disable-line react-hooks/exhaustive-deps -- round re-renders the slots
  const release = useCallback((slot: string) => { claims.current.delete(slot); }, []);
  const rebalance = useCallback(() => setRound((r) => r + 1), []);
  const ordered = useMemo(() => {
    const out: Partial<Record<Placement, PublicAd[]>> = {};
    // The first card comes off the deck; the rest follow in a weighted-random order.
    for (const p of BY_INDEX) {
      const list = config.ads[p];
      if (!list) continue;
      const lead = deckFor(p).draw(list);
      out[p] = lead ? [lead, ...shuffleWeighted(list.filter((a) => a !== lead))] : list;
    }
    return out;
  }, [config, turn]);   // eslint-disable-line react-hooks/exhaustive-deps -- a new turn reshuffles
  const value = useMemo(() => ({ ...config, ordered, claim, release, rebalance }), [config, ordered, claim, release, rebalance]);

  // Rotate only when some slot has a choice (the pop-up paces itself), and never in a hidden tab.
  const rotates = (Object.entries(config.ads) as [Placement, PublicAd[]][]).some(([p, list]) => p !== 'popup' && list.length > 1);
  useEffect(() => {
    if (!rotates) return;
    const timer = setInterval(() => { if (document.visibilityState === 'visible') setTurn((t) => t + 1); }, ROTATE_MS);
    return () => clearInterval(timer);
  }, [rotates]);

  useEffect(() => {
    let alive = true;
    const load = () => fetchAdConfig()
      .then((c) => { if (alive) setConfig(c); })
      .catch(() => { /* no ads is the safe answer when the server can't be reached */ });
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, REFRESH_MS);
    return () => { alive = false; clearInterval(timer); };
  }, [user?.id, user?.role]);

  return <AdsContext.Provider value={value}>{children}</AdsContext.Provider>;
}

export const useAds = () => useContext(AdsContext);
