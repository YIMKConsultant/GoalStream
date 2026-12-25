import { api, ApiError } from './client.js';
import type { StreamLink, WatchQuota } from '../types.js';

/**
 * Watching goes through the daily limit on the server. Stream links are only
 * handed out by GET /api/matches/:id/streams, which takes one of today's
 * slots (reopening a match already opened today is free).
 */

export type WatchRefusal = {
  code: 'DAILY_LIMIT_REACHED' | 'WATCH_BLOCKED' | 'ERROR';
  message: string;
  role?: WatchQuota['role'];
  limit?: number;
  used?: number;
  resets_at?: string;
};

export type WatchResult = { ok: true; streams: StreamLink[] } | ({ ok: false } & WatchRefusal);

export async function openStreams(matchId: string): Promise<WatchResult> {
  try {
    const streams = await api.get<StreamLink[]>(`/matches/${encodeURIComponent(matchId)}/streams`);
    return { ok: true, streams: Array.isArray(streams) ? streams : [] };
  } catch (err) {
    const e = err as ApiError;
    const code = e?.data?.code;
    if (code === 'DAILY_LIMIT_REACHED' || code === 'WATCH_BLOCKED') {
      return { ok: false, code, message: e.message, role: e.data.role, limit: e.data.limit, used: e.data.used, resets_at: e.data.resets_at };
    }
    return { ok: false, code: 'ERROR', message: e?.message || 'Could not load the stream' };
  }
}

export const fetchQuota = () => api.get<WatchQuota>('/watch/quota');

/** Player heartbeat: adds `seconds` of viewing time to the session. */
export async function pingWatch(matchId: string, seconds: number, sessionId?: number, server?: string): Promise<number | undefined> {
  try {
    const r = await api.post<{ session_id?: number } | undefined>('/watch/ping', { match_id: matchId, seconds, session_id: sessionId, server });
    return r?.session_id ?? sessionId;
  } catch {
    return sessionId;
  }
}

/** "in 5h 12m" until the daily reset. */
export function untilReset(iso?: string): string {
  if (!iso) return '';
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'now';
  const m = Math.ceil(ms / 60000);
  return m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)}h ${m % 60}m`;
}

/** "2 of 3 matches left today" / "Unlimited" / "Watching is blocked". */
export function quotaText(q: WatchQuota | null): string {
  if (!q) return '';
  if (q.limit === -1) return 'Unlimited matches';
  if (q.limit === 0) return 'Watching is not available';
  const left = Math.max(q.limit - q.used, 0);
  return `${left} of ${q.limit} ${q.limit === 1 ? 'match' : 'matches'} left today`;
}
