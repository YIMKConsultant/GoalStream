import type { Response } from 'express';

/**
 * A few-seconds cache of whole public JSON answers (fixtures, leagues, teams,
 * search), keyed by path + query. The answer is the same for every visitor
 * and the feed itself only changes every 20 s or more, but building and
 * serialising a full fixtures list costs ~50 ms of CPU — on match day
 * hundreds of identical requests a second would queue behind each other.
 * Concurrent requests for the same key share one build (no stampede).
 *
 * Also sets `Cache-Control: public, max-age=<ttl>` so a CDN in front of the
 * API can absorb the same traffic (PERF-06).
 */
type Entry = { body: string; expires: number };
const store = new Map<string, Entry>();
const building = new Map<string, Promise<string>>();
const MAX_ENTRIES = 500;

export async function sendCachedJson(res: Response, key: string, ttlMs: number, build: () => Promise<unknown>): Promise<void> {
  const now = Date.now();
  let body = store.get(key);
  if (!body || body.expires <= now) {
    let pending = building.get(key);
    if (!pending) {
      pending = build().then((value) => JSON.stringify(value));
      building.set(key, pending);
      pending.finally(() => building.delete(key)).catch(() => {});
    }
    const text = await pending;
    if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value!);
    body = { body: text, expires: Date.now() + ttlMs };
    store.set(key, body);
  }
  res.setHeader('Cache-Control', `public, max-age=${Math.max(1, Math.round(ttlMs / 1000))}, stale-while-revalidate=15`);
  res.type('application/json').send(body.body);
}

/** For tests. */
export const clearMicroCache = () => store.clear();
