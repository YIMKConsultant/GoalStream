/*
 * GoalStream service worker.
 *
 *   Pages (navigations)   network first; the last copy of that page if the
 *                         network fails; offline.html if there is none.
 *   /assets/*             cache first — the file names change with their content.
 *   icons, manifest       stale-while-revalidate.
 *   Everything else       not touched: the API (scores, streams, accounts) is on
 *                         another origin and is never cached here, so scores can
 *                         never be served stale by this worker (PWA-02).
 *
 * BUILD is replaced with the build id by scripts/prerender.mjs, so every
 * deploy is a new worker; the page then offers "Refresh" (src/lib/pwa.ts)
 * and never reloads by itself in the middle of a match.
 */
const BUILD = '__BUILD__';
const PAGES = `goalstream-pages-${BUILD}`;
const ASSETS = 'goalstream-assets';
const STATIC = `goalstream-static-${BUILD}`;
const PRECACHE = ['/offline.html', '/offline.js', '/icon-192.png', '/icon-512.png', '/favicon.ico', '/manifest.webmanifest'];
const NEVER = /^\/(admin|login|signup|forgot-password|profile)(\/|$)/;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([PAGES, ASSETS, STATIC]);
    for (const name of await caches.keys()) if (name.startsWith('goalstream-') && !keep.has(name)) await caches.delete(name);
    // Old hashed assets: keep only what the current pages reference is overkill — cap the size instead.
    const assets = await caches.open(ASSETS);
    const keys = await assets.keys();
    for (const req of keys.slice(0, Math.max(0, keys.length - 120))) await assets.delete(req);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    if (NEVER.test(url.pathname) || url.pathname.endsWith('.mobileconfig')) return;   // the iOS profile download goes straight to the network
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) {
          const copy = res.clone();
          caches.open(PAGES).then((c) => c.put(url.pathname, copy));
        }
        return res;
      } catch {
        return (await caches.match(url.pathname, { cacheName: PAGES }))
          || (await caches.match('/offline.html'))
          || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
      }
    })());
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const hit = await caches.match(req, { cacheName: ASSETS });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) { const copy = res.clone(); caches.open(ASSETS).then((c) => c.put(req, copy)); }
      return res;
    })());
    return;
  }

  if (/\.(png|ico|svg|webmanifest|jpg)$/.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC);
      const hit = await cache.match(req);
      const refresh = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || refresh;
    })());
  }
});
