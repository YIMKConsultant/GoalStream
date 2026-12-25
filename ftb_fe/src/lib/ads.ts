/**
 * FTB's own ads — the website's side. Everything comes from our backend
 * (GET /api/ads); there is no ad network, script tag or SDK. The server
 * decides who sees what: when ads are off, a placement is switched off, or
 * the viewer's role is ad-free, it simply sends nothing.
 */
import { api } from './client.js';
import { apiUrl } from './config.js';

export type AdFormat = 'banner' | 'leaderboard' | 'rectangle' | 'popup';

/** Slot ids — the same on the website, the app and the server (server/ads/placements.ts). */
export type Placement =
  | 'page_banner' | 'live_match' | 'home_top' | 'home_mid' | 'match_above_player' | 'match_below_player'
  | 'list_inline' | 'sidebar' | 'site_footer' | 'popup';

export interface PublicAd {
  id: number;
  title: string;
  advertiser: string | null;
  format: AdFormat;
  width: number;
  height: number;
  image_url: string;
  /** Goes through our server, which counts the click and redirects to the advertiser. */
  click_url: string;
  /** The same two as API paths (absent from older servers). */
  image_path?: string;
  click_path?: string;
  /** How often a rotating slot picks it: normal 1, high 2, max 4 (absent from older servers). */
  weight?: number;
}

export interface PlacementInfo { id: Placement; format: AdFormat; width: number; height: number; enabled: boolean }

export interface AdConfig {
  enabled: boolean;
  placements: PlacementInfo[];
  /** In a weighted-random order; a placement with nothing running is absent. */
  ads: Partial<Record<Placement, PublicAd[]>>;
  /** The pop-up's pacing (Admin → Settings); absent from older servers. */
  popup?: PopupRules;
}

export interface PopupRules {
  /** Seconds between two pop-ups, counted from when the last one was closed. */
  every_seconds?: number;
  /** The same in whole minutes, from servers before every_seconds. */
  every_minutes?: number;
  /** The close button appears after this many seconds (0 = at once). */
  close_after_seconds: number;
}

/** How often slots with more than one campaign switch to another. */
export const ROTATE_MS = 20_000;

/**
 * A shuffled playlist of ads. Each cycle deals every ad as many times as its
 * weight (normal 1, high 2, max 4) in a random order, so over a cycle the
 * shares are exact (a max ad gets four turns to a normal ad's one), nobody
 * waits long, and the order is never predictable. An ad does not come up
 * twice in a row while another can be shown.
 */
export class AdDeck {
  private cards: number[] = [];

  constructor(private last: number | null = null) {}

  /** The next ad from `list` that `ok` accepts (e.g. not already on the page), or null. */
  draw(list: PublicAd[], ok: (ad: PublicAd) => boolean = () => true): PublicAd | null {
    const byId = new Map(list.map((a) => [a.id, a]));
    this.cards = this.cards.filter((id) => byId.has(id));   // campaigns that ended meanwhile
    for (let fresh = 0; fresh < 2; fresh++) {
      if (!this.cards.length) this.cards = deal(list, this.last);
      const usable = (id: number) => ok(byId.get(id)!);
      let i = this.cards.findIndex((id) => id !== this.last && usable(id));
      if (i < 0) i = this.cards.findIndex(usable);
      if (i >= 0) {
        const [id] = this.cards.splice(i, 1);
        this.last = id;
        return byId.get(id)!;
      }
      this.cards = [];   // nothing usable left in this cycle: deal a new one
    }
    return null;
  }
}

function deal(list: PublicAd[], last: number | null): number[] {
  const cards = list.flatMap((a) => Array<number>(Math.max(1, Math.round(a.weight ?? 1))).fill(a.id));
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

/** The whole list in a weighted-random order: heavier ads tend to come first. */
export const shuffleWeighted = (list: PublicAd[]): PublicAd[] => list
  .map((ad) => ({ ad, key: Math.random() ** (1 / (ad.weight ?? 1)) }))
  .sort((a, b) => b.key - a.key)
  .map((x) => x.ad);

export const EMPTY_CONFIG: AdConfig = { enabled: false, placements: [], ads: {} };

/**
 * Empty slots show a dashed outline with their size when the site is built
 * with VITE_AD_PLACEHOLDERS=true — for laying out pages, never in production.
 */
export const showPlaceholders = String(import.meta.env.VITE_AD_PLACEHOLDERS ?? '').toLowerCase() === 'true';

/**
 * The token is sent when signed in, so ad-free roles get an empty answer.
 *
 * The image and click links are rebuilt from their paths on the API address
 * this site already uses: behind a proxy the server can only guess its own
 * scheme, and an http:// image on this https:// page is mixed content.
 */
export const fetchAdConfig = () => api.get<AdConfig>('/ads?platform=web').then((config) => {
  for (const list of Object.values(config.ads ?? {})) {
    for (const ad of list ?? []) {
      if (ad.image_path) ad.image_url = apiUrl(ad.image_path);
      if (ad.click_path) ad.click_url = apiUrl(ad.click_path);
    }
  }
  return config;
});

// ── Impressions ─────────────────────────────────────────────────────────────

// Seen ads are reported in small batches rather than one request each. The
// server ignores repeats from the same viewer, so a lost or doubled batch
// does no harm.
const FLUSH_MS = 4000;
const MAX_BATCH = 50;
let queue: { id: number; placement: Placement }[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  timer = null;
  if (!queue.length) return;
  const items = queue.splice(0, MAX_BATCH);
  // keepalive lets the report finish while the tab closes or navigates away.
  fetch(apiUrl('/api/ads/impressions'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform: 'web', items }),
    keepalive: true,
  }).catch(() => { /* counting is best-effort */ });
  if (queue.length) timer = setTimeout(flush, FLUSH_MS);
}

export function reportImpression(id: number, placement: Placement) {
  queue.push({ id, placement });
  if (queue.length >= MAX_BATCH) flush();
  else if (!timer) timer = setTimeout(flush, FLUSH_MS);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
}
