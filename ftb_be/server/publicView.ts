import type { ApiStatus, Match, StreamLink } from './types.js';
import type { ClientKind } from './presence.js';
import { viewersByMatch } from './presence.js';
import { popularity } from './popularity.js';
import { streamCenter } from './streams/streamCenter.js';
import { needsRelay, relayPath } from './streams/relay.js';

/**
 * What anyone may see of a match. Stream URLs are never part of a public
 * payload (feed snapshot, lists, search…): they are handed out only by
 * GET /api/matches/:id/streams, which applies the daily watch limit. The
 * lists carry `streamCount` instead so clients know a stream exists.
 *
 * Nothing public names the upstream data provider: no upstream ids, hosts,
 * key state or upstream error text. Those stay on the server and in the
 * admin console (GET /api/admin/overview).
 */
export type PublicMatch = Omit<Match, 'streams'> & { streams: []; streamCount: number; popularity: number };

export function publicMatch(m: Match, viewers: Map<string, number> = viewersByMatch()): PublicMatch {
  // Counts admin-added links and leaves out the ones an admin switched off.
  const streamCount = streamCenter.streamCount(m.id, m.streams?.length ?? 0);
  // For "most popular first" on the Live and Scores pages (popularity.ts).
  return { ...m, streams: [], streamCount, popularity: popularity(m, viewers.get(m.id) ?? 0, streamCount) };
}

export const publicMatches = (list: Match[]) => {
  const viewers = viewersByMatch();
  return list.map((m) => publicMatch(m, viewers));
};

/** Feed health as the website sees it — whether matches can load, nothing about where they come from. */
export interface PublicStatus {
  available: boolean;
  /** True while the last good feed is being served because a refresh failed. */
  stale: boolean;
  serverTime: string;
  liveMatchesCount: number;
  totalMatchesCount: number;
  feedUpdatedAt: string | null;
}

/**
 * The mobile app (ftb_app) predates PublicStatus and reads `hasRapidApiKey`,
 * `mode` and `upstreamError`, so tagged app requests keep those fields —
 * with neutral values — until every installed build reads `available`.
 */
export type MobileStatus = PublicStatus & { hasRapidApiKey: boolean; mode: string; upstreamError: string | null };

export function publicStatus(s: ApiStatus): PublicStatus;
export function publicStatus(s: ApiStatus, client: ClientKind): PublicStatus | MobileStatus;
export function publicStatus(s: ApiStatus, client: ClientKind = 'web'): PublicStatus | MobileStatus {
  const base: PublicStatus = {
    available: s.hasRapidApiKey,
    stale: s.hasRapidApiKey && s.upstreamError !== null,
    serverTime: s.serverTime,
    liveMatchesCount: s.liveMatchesCount,
    totalMatchesCount: s.totalMatchesCount,
    feedUpdatedAt: s.feedUpdatedAt,
  };
  if (client !== 'mobile') return base;
  return {
    ...base,
    hasRapidApiKey: base.available,
    mode: base.available ? 'connected' : 'unavailable',
    upstreamError: base.stale ? 'Feed update delayed' : base.available ? null : 'Feed unavailable',
  };
}

/**
 * Stream links as a client receives them — only what its player needs.
 * Ids are renumbered and feed links are renamed "Source 1, 2…", so nothing
 * names the upstream provider or its player pages. The website plays `url`;
 * the app's player also needs the CDN request headers and the stream type.
 * Links an admin added keep the name the admin gave them.
 */
export function publicStreams(list: StreamLink[], client: ClientKind): Partial<StreamLink>[] {
  // The app's native player plays media URLs only, not iframe player pages.
  // Release builds of the app allow no plain-http traffic (AND-14): http HLS
  // goes through the relay like on the website, and http links the relay
  // cannot carry (FLV and other non-HLS media) are not offered to the app.
  const playable = list.filter((s) => (client === 'mobile' ? !s.embed && (s.isHls || !isPlainHttp(s.url)) : browserPlayable(s)));
  return playable.map((s, i) => {
    const id = `s${i + 1}`;
    const name = s.id.startsWith('manual-') ? s.name : `Source ${i + 1}`;
    if (client === 'mobile') {
      if (isPlainHttp(s.url)) {
        // Site-relative (/api/relay/…): the app resolves it against its API address.
        return { id, name, quality: s.quality, url: relayPath(s.url, s.headers), isHls: true, ...(s.streamType ? { streamType: s.streamType } : {}) };
      }
      return {
        id, name, quality: s.quality, url: s.url, isHls: s.isHls,
        ...(s.headers ? { headers: s.headers } : {}),
        ...(s.streamType ? { streamType: s.streamType } : {}),
      };
    }
    // A link that needs CDN headers or is plain http goes through the relay
    // (streams/relay.ts) — the browser can't play it directly.
    const url = !s.embed && s.isHls && needsRelay(s.url, s.headers) ? relayPath(s.url, s.headers) : s.url;
    return { id, name, quality: s.quality, url, isHls: s.isHls, ...(s.embed ? { embed: true } : {}) };
  });
}

// HTTP-FLV is a native-player format; no browser plays it in a <video>.
const browserPlayable = (s: StreamLink) => s.embed || s.isHls || !/\.flv(\?|#|$)/i.test(s.url);

const isPlainHttp = (url: string) => /^http:\/\//i.test(url);
