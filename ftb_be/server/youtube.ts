import { exec, one } from './db/pool.js';

/**
 * The YouTube Data API v3, as the match-highlights finder uses it
 * (server/matchHighlights.ts): search.list and videos.list, nothing else.
 *
 * The key is YOUTUBE_API_KEY in .env — server-side only. It goes in the
 * X-Goog-Api-Key header, never in a URL, so it cannot end up in a log line,
 * an error message or a proxy's access log. In Google Cloud Console restrict
 * it to the YouTube Data API v3 and to this server's IP address.
 *
 * Quota: Google gives 10,000 units a day (YOUTUBE_DAILY_UNITS when the
 * project has more), reset at midnight Pacific time. search.list costs 100,
 * videos.list 1 (for up to 50 videos). Every call is counted in MySQL
 * (youtube_quota) *before* it is sent — Google charges failed calls too — and
 * a call that would go past the caller's ceiling is not sent. A
 * quotaExceeded answer stops all calls until the next Pacific midnight; a
 * key Google rejects stops them for an hour.
 */

export const SEARCH_COST = 100;
export const VIDEOS_COST = 1;

const API = 'https://www.googleapis.com/youtube/v3';
const FETCH_TIMEOUT_MS = 15_000;
const KEY_PAUSE_MS = 60 * 60 * 1000;

export const apiKey = () => (process.env.YOUTUBE_API_KEY ?? '').trim();
export const dailyUnits = () => Math.max(100, Number(process.env.YOUTUBE_DAILY_UNITS) || 10_000);

/** The quota day: Google resets the counter at midnight in Los Angeles. */
export function quotaDay(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export class YouTubeError extends Error {
  constructor(message: string, readonly reason: string, readonly status: number) { super(message); }
}

let pausedUntil = 0;
let pauseReason = '';

/** Units spent today and whether Google said the quota is used up. */
export async function usage(): Promise<{ units: number; exhausted: boolean }> {
  const row = await one('SELECT units, exhausted FROM youtube_quota WHERE day = ?', [quotaDay()]);
  return { units: Number(row?.units ?? 0), exhausted: Boolean(row?.exhausted) };
}

/**
 * Reserve `cost` units, unless that would take today's total past `ceiling`.
 * One statement, so two callers can never both squeeze under the ceiling.
 */
async function reserve(cost: number, ceiling: number): Promise<boolean> {
  const day = quotaDay();
  await exec('INSERT IGNORE INTO youtube_quota (day) VALUES (?)', [day]);
  const res = await exec(
    'UPDATE youtube_quota SET units = units + ? WHERE day = ? AND exhausted = 0 AND units + ? <= ?',
    [cost, day, cost, Math.min(ceiling, dailyUnits())],
  );
  return res.affectedRows === 1;
}

/** Whether a call costing `cost` may go out now under `ceiling` (no units spent). */
export async function canSpend(cost: number, ceiling: number): Promise<boolean> {
  if (!apiKey() || Date.now() < pausedUntil) return false;
  const u = await usage();
  return !u.exhausted && u.units + cost <= Math.min(ceiling, dailyUnits());
}

async function call<T>(endpoint: string, params: Record<string, string>, cost: number, ceiling: number): Promise<T | null> {
  const key = apiKey();
  if (!key || Date.now() < pausedUntil) return null;
  if (!(await reserve(cost, ceiling))) return null;
  const res = await fetch(`${API}/${endpoint}?${new URLSearchParams(params)}`, {
    headers: { 'X-Goog-Api-Key': key, Accept: 'application/json' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (res.ok) return (await res.json()) as T;
  let reason = '';
  let message = `HTTP ${res.status}`;
  try {
    const body = await res.json() as { error?: { message?: string; errors?: { reason?: string }[] } };
    reason = body.error?.errors?.[0]?.reason ?? '';
    message = body.error?.message ?? message;
  } catch { /* not JSON */ }
  if (/quotaExceeded|dailyLimitExceeded|rateLimitExceeded/.test(reason)) {
    await exec('UPDATE youtube_quota SET exhausted = 1 WHERE day = ?', [quotaDay()]);
  } else if (reason === 'keyInvalid' || reason === 'keyExpired' || res.status === 403) {
    // A wrong or restricted key, or the API not switched on for the project.
    pausedUntil = Date.now() + KEY_PAUSE_MS;
    if (pauseReason !== reason) console.warn(`[YouTube] Calls paused for an hour: ${message}`);
    pauseReason = reason;
  }
  throw new YouTubeError(message, reason, res.status);
}

// ── search.list ────────────────────────────────────────────────────────────

export interface SearchParams {
  q: string;
  publishedAfter: Date;
  publishedBefore: Date;
  maxResults?: number;
}

/** Video ids for a query: embeddable videos only, published in the window. 100 units. */
export async function searchVideos(p: SearchParams, ceiling: number): Promise<string[] | null> {
  const data = await call<{ items?: { id?: { videoId?: string } }[] }>('search', {
    part: 'id',
    type: 'video',
    videoEmbeddable: 'true',
    videoSyndicated: 'true',
    q: p.q,
    order: 'relevance',
    maxResults: String(p.maxResults ?? 15),
    publishedAfter: p.publishedAfter.toISOString(),
    publishedBefore: p.publishedBefore.toISOString(),
    fields: 'items/id/videoId',
  }, SEARCH_COST, ceiling);
  if (!data) return null;
  return (data.items ?? []).map((i) => i.id?.videoId).filter((id): id is string => !!id && /^[\w-]{11}$/.test(id));
}

// ── videos.list ────────────────────────────────────────────────────────────

/** What GoalStream needs to know about one video. */
export interface VideoInfo {
  id: string;
  title: string;
  description: string;
  channelId: string;
  channelTitle: string;
  publishedAt: string;
  categoryId: string;
  /** 'none' for an ordinary upload; 'live' / 'upcoming' for a broadcast. */
  liveBroadcastContent: string;
  durationSec: number;
  views: number;
  privacyStatus: string;
  uploadStatus: string;
  embeddable: boolean;
  ageRestricted: boolean;
  /** Two-letter codes; null when the owner set no such list. */
  allowedCountries: string[] | null;
  blockedCountries: string[] | null;
  thumbnail: string;
}

/** "PT1H2M3S" → 3723. */
export function isoDurationSec(iso: string): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso ?? '');
  if (!m) return 0;
  const [, d, h, min, s] = m.map((x) => Number(x) || 0);
  return d * 86_400 + h * 3600 + min * 60 + s;
}

const countries = (v: unknown) => (Array.isArray(v) ? v.filter((c): c is string => typeof c === 'string' && /^[A-Z]{2}$/.test(c)) : null);

export function toVideoInfo(item: any): VideoInfo | null {
  if (!item?.id || !item.snippet) return null;
  const sn = item.snippet;
  const th = sn.thumbnails ?? {};
  const region = item.contentDetails?.regionRestriction ?? {};
  return {
    id: item.id,
    title: String(sn.title ?? ''),
    description: String(sn.description ?? ''),
    channelId: String(sn.channelId ?? ''),
    channelTitle: String(sn.channelTitle ?? ''),
    publishedAt: String(sn.publishedAt ?? ''),
    categoryId: String(sn.categoryId ?? ''),
    liveBroadcastContent: String(sn.liveBroadcastContent ?? 'none'),
    durationSec: isoDurationSec(item.contentDetails?.duration),
    views: Number(item.statistics?.viewCount) || 0,
    privacyStatus: String(item.status?.privacyStatus ?? ''),
    uploadStatus: String(item.status?.uploadStatus ?? ''),
    embeddable: item.status?.embeddable === true,
    ageRestricted: item.contentDetails?.contentRating?.ytRating === 'ytAgeRestricted',
    allowedCountries: countries(region.allowed),
    blockedCountries: countries(region.blocked),
    thumbnail: (th.maxres ?? th.standard ?? th.high ?? th.medium ?? th.default)?.url ?? `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
  };
}

/**
 * Details of up to 50 videos per unit. Videos that are gone (deleted, made
 * private) are simply missing from the answer.
 */
export async function getVideos(ids: string[], ceiling: number): Promise<Map<string, VideoInfo> | null> {
  const out = new Map<string, VideoInfo>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 50) {
    const data = await call<{ items?: unknown[] }>('videos', {
      part: 'snippet,contentDetails,status,statistics',
      id: unique.slice(i, i + 50).join(','),
      maxResults: '50',
      fields: 'items(id,snippet(publishedAt,channelId,title,description,thumbnails,channelTitle,categoryId,liveBroadcastContent),'
        + 'contentDetails(duration,regionRestriction,contentRating/ytRating),status(uploadStatus,privacyStatus,embeddable),statistics/viewCount)',
    }, VIDEOS_COST, ceiling);
    if (!data) return i ? out : null;
    for (const item of data.items ?? []) {
      const v = toVideoInfo(item);
      if (v) out.set(v.id, v);
    }
  }
  return out;
}
