import { createHash } from 'crypto';
import type { Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import type { FeedSnapshot } from './types.js';
import { rapidApiService } from './rapidApi.js';
import * as presence from './presence.js';
import { clientIp } from './presence.js';
import { isAllowedOrigin } from './cors.js';
import { publicMatches, publicStatus } from './publicView.js';
import { streamCenter } from './streams/streamCenter.js';
import * as maintenance from './maintenance.js';
import { indexSnapshot, makePatch, type Indexed } from './feedPatch.js';

/**
 * Pushes the fixtures feed to browsers over Socket.IO instead of having each
 * tab poll four endpoints every 15 seconds.
 *
 * One ticker builds a snapshot (matches, leagues, teams, status) from the
 * service's stored copy — it never calls RapidAPI itself; the service's
 * scheduler does (rapidApi.ts) — and broadcasts it when its content has
 * changed. The hub tells the service how many viewers are connected, so live
 * scores are fetched only while someone is watching.
 *
 * Clients that connect with ?feed=2 get the full snapshot once and then only
 * what changed (feed:patch, see feedPatch.ts); others get every full snapshot.
 * Rooms: full-web, full-mobile, patch-web, patch-mobile.
 */

// How often the snapshot is rebuilt from the cache (upstream is only called
// when LIVE_REFRESH_SECONDS / FEED_REFRESH_SECONDS are due). Short, so a due
// refresh is not held back by up to a whole tick. Live minutes are derived from kickoff
// time, so this is also how often a running clock advances on screen.
const TICK_MS = 5_000;

export function attachFeedHub(httpServer: HttpServer) {
  const io = new Server(httpServer, {
    serveClient: false,
    // The website connects from its own origin; allow the ones in CORS_ORIGINS.
    cors: { origin: (origin, cb) => cb(null, isAllowedOrigin(origin)) },
  });
  // The website and the mobile app get the same feed with a different status
  // shape (see publicStatus); app sockets sit in the full-mobile / patch-mobile rooms.
  let last: { hash: string; web: FeedSnapshot & { version: string }; mobile: FeedSnapshot & { version: string }; index: Indexed } | null = null;
  let building: Promise<void> | null = null;
  // Open sites and apps. RapidAPI's live scores are fetched only while this is above 0.
  let viewers = 0;

  async function buildSnapshot(): Promise<{ web: FeedSnapshot; mobile: FeedSnapshot }> {
    const [matches, leagues, teams, status] = await Promise.all([
      rapidApiService.getMatches({ status: 'all' }),
      rapidApiService.getLeagues(),
      rapidApiService.getTeams(),
      rapidApiService.getStatus(),
    ]);
    // Stream URLs are never broadcast — only /api/matches/:id/streams hands them out.
    const base = { matches: publicMatches(matches), leagues, teams };
    return {
      web: { ...base, status: publicStatus(status) },
      mobile: { ...base, status: publicStatus(status, 'mobile') },
    };
  }

  const snapshotFor = (client: 'web' | 'mobile') => last && (client === 'mobile' ? last.mobile : last.web);

  // serverTime changes every call, so the hash covers only what viewers see.
  function hashOf(s: FeedSnapshot): string {
    const { serverTime: _ignored, ...status } = s.status;
    return createHash('sha1')
      .update(JSON.stringify([s.matches, s.leagues, s.teams, status]))
      .digest('hex');
  }

  // Rebuild and broadcast if anything changed. Concurrent calls share one build.
  function tick(force = false): Promise<void> {
    if (building) return building;
    if (!force && io.engine.clientsCount === 0) return Promise.resolve();
    // No feed during maintenance (see maintenance.ts).
    if (maintenance.isOn()) return Promise.resolve();
    building = (async () => {
      try {
        const built = await buildSnapshot();
        const hash = hashOf(built.web);
        if (!last || last.hash !== hash) {
          const version = hash.slice(0, 12);
          const web = { ...built.web, version };
          const mobile = { ...built.mobile, version };
          const index = indexSnapshot(web, version);
          const prev = last;
          last = { hash, web, mobile, index };
          io.to('full-web').emit('feed:update', web);
          io.to('full-mobile').emit('feed:update', mobile);
          if (prev) {
            io.to('patch-web').emit('feed:patch', makePatch(prev.index, index, web));
            io.to('patch-mobile').emit('feed:patch', makePatch(prev.index, index, mobile));
          } else {
            io.to('patch-web').emit('feed:update', web);
            io.to('patch-mobile').emit('feed:update', mobile);
          }
        }
      } catch (err) {
        console.error('[FeedHub] Could not build the feed snapshot:', err);
      } finally {
        building = null;
      }
    })();
    return building;
  }

  // One person can't hold hundreds of live connections: at most
  // SOCKET_MAX_PER_IP (default 50 — mobile carriers share one IP between many phones) per address; the rest are refused.
  const perIp = new Map<string, number>();
  const maxPerIp = Math.max(1, Number(process.env.SOCKET_MAX_PER_IP) || 50);
  io.use((socket, next) => {
    const ip = clientIp(socket.handshake.headers, socket.handshake.address);
    const n = perIp.get(ip) ?? 0;
    if (n >= maxPerIp) return next(new Error('Too many connections from this address'));
    perIp.set(ip, n + 1);
    socket.once('disconnect', () => {
      const left = (perIp.get(ip) ?? 1) - 1;
      if (left <= 0) perIp.delete(ip); else perIp.set(ip, left);
    });
    next();
  });

  io.on('connection', (socket) => {
    // Every open tab holds one socket, so this is also how presence knows who
    // is on the site between HTTP requests.
    const h = socket.handshake.headers;
    // The mobile app connects with ?client=mobile (and an X-GoalStream-Client header).
    const client = presence.clientKind(socket.handshake.query.client ?? h['x-goalstream-client']);
    presence.socketOpened(socket.id, clientIp(h, socket.handshake.address), String(h['user-agent'] ?? ''), h['cf-ipcountry'] as string | undefined, client);
    socket.on('presence:page', (page: unknown) => presence.socketPage(socket.id, page));
    socket.on('disconnect', () => {
      presence.socketClosed(socket.id);
      viewers = Math.max(0, viewers - 1);
      void rapidApiService.viewersChanged(viewers);
    });
    const patches = String(socket.handshake.query.feed ?? '') === '2';
    socket.join(`${patches ? 'patch' : 'full'}-${client === 'mobile' ? 'mobile' : 'web'}`);

    // Every client learns the maintenance state first, on every (re)connect.
    socket.emit('maintenance', maintenance.publicView());

    // Whatever we already have goes out immediately, so the page never waits.
    // The first viewer after a quiet spell also brings live scores up to date
    // (one RapidAPI request, only if they are older than LIVE_REFRESH_SECONDS),
    // and the fresh snapshot follows a moment later.
    if (last && !maintenance.isOn()) socket.emit('feed:update', snapshotFor(client));
    viewers += 1;
    void rapidApiService.viewersChanged(viewers).finally(() => void tick(true));

    // Pull-to-refresh: at most once every 5 s per connection — each one rebuilds
    // and resends the whole snapshot, so spamming it would load the server.
    let lastRefresh = 0;
    socket.on('feed:refresh', async () => {
      if (Date.now() - lastRefresh < 5000) return;
      lastRefresh = Date.now();
      if (maintenance.isOn()) { socket.emit('maintenance', maintenance.publicView()); return; }
      await tick(true);
      // Tell the requester it finished even when nothing changed.
      if (last) socket.emit('feed:update', snapshotFor(client));
    });
  });

  setInterval(() => void tick(), TICK_MS);
  // Maintenance switched on or off: everyone hears at once. Switched off, a
  // fresh feed follows for every open page and app — nobody has to reload.
  maintenance.maintenanceEvents.on('change', (view) => {
    io.emit('maintenance', view);
    if (!view.enabled) {
      last = null;
      void tick(true);
    }
  });
  // An admin's stream-link change goes out at once, not on the next tick.
  streamCenter.on('change', () => void tick());
  console.log('[FeedHub] Socket.IO feed hub attached');
  return io;
}
