// Must be the first import: ES imports are hoisted, and rapidApi.js reads process.env at module load.
import './server/loadEnv.js';
import express from 'express';
import http from 'http';
import os from 'os';
import { rapidApiService } from './server/rapidApi.js';
import { attachFeedHub } from './server/feedHub.js';
import { corsMiddleware, allowedOrigins, lanAllowed } from './server/cors.js';
import { authRouter } from './server/routes/auth.js';
import { adminRouter } from './server/routes/admin.js';
import { meRouter } from './server/routes/me.js';
import { watchRouter, streamsHandler } from './server/routes/watch.js';
import { appsPublicRouter } from './server/routes/apps.js';
import { initStorage as initAppStorage } from './server/releases/releases.js';
import { adsPublicRouter } from './server/routes/ads.js';
import { initStorage as initAdStorage } from './server/ads/ads.js';
import * as presence from './server/presence.js';
import { clientIp } from './server/presence.js';
import { publicMatch, publicMatches, publicStatus } from './server/publicView.js';
import { getNews } from './server/news.js';
import { getHighlights, highlightForMatch } from './server/highlights.js';
import * as matchHighlights from './server/matchHighlights.js';
import { createLimiter, rateLimit } from './server/rateLimit.js';
import { applySchema } from './server/db/applySchema.js';
import { migrateMatchIds } from './server/db/migrateMatchIds.js';
import { pool } from './server/db/pool.js';
import * as settings from './server/settingsStore.js';
import * as stats from './server/db/stats.js';
import { authOf, requestClient, trustedIp } from './server/auth.js';
import { streamCenter } from './server/streams/streamCenter.js';
import { relayRouter } from './server/streams/relay.js';
import * as apiCalls from './server/db/apiCalls.js';
import * as maintenance from './server/maintenance.js';
import * as monitor from './server/monitor.js';
import * as crashes from './server/db/crashes.js';
import { sendCachedJson } from './server/microCache.js';
import * as trap from './server/trap.js';
import * as securityAlerts from './server/securityAlerts.js';
import { honeypotRouter } from './server/honeypotIngest.js';

/**
 * GoalStream API server — REST under /api, the live feed over Socket.IO.
 *
 * Serves data only. The website (ftb_fe) and the mobile app (ftb_app) are
 * separate clients that reach this server by URL; browsers are allowed in
 * by CORS_ORIGINS (see server/cors.ts).
 *
 * Accounts and activity live in MySQL (DB_* in .env, tables in
 * database/schema.sql). Fixtures, scores and video come from RapidAPI; the
 * stream manager (server/streams/) keeps admin-added and switched-off stream
 * links in the mc_* tables.
 */
/**
 * Which address a phone should use. Windows also has virtual adapters (WSL,
 * Hyper-V, VirtualBox, VPNs) whose addresses a phone can never reach — those
 * are listed separately so the Wi-Fi one is obvious.
 */
function printLanAddresses(port: number) {
  const virtual = /(vethernet|wsl|hyper-v|virtualbox|vmware|docker|vbox|loopback|tailscale|zerotier|hamachi|bluetooth)/i;
  const good: string[] = [];
  const skip: string[] = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      (virtual.test(name) ? skip : good).push(`${a.address}  (${name})`);
    }
  }
  if (good.length) {
    console.log('[GoalStream] For a phone on the same Wi-Fi, use one of:');
    for (const g of good) console.log(`             http://${g.split(' ')[0]}:${port}   ← ${g.split('(')[1]?.replace(')', '') ?? ''}`);
  }
  if (skip.length) console.log(`[GoalStream] Not reachable from a phone (virtual adapters): ${skip.join(', ')}`);
}

/** Reported by /api/health; bump with each release (also in openapi.yaml). */
const API_VERSION = '1.1.0';

async function connectDatabase() {
  const where = `${process.env.DB_USER || 'root'}@${process.env.DB_HOST || '127.0.0.1'}:${process.env.DB_PORT || 3306}/${process.env.DB_NAME || 'goalstream'}`;
  try {
    await pool.query('SELECT 1');
  } catch (err: any) {
    console.error(`\n[DB] Cannot connect to MySQL at ${where}: ${err.code ?? ''} ${err.message}`);
    if (err.code === 'ER_BAD_DB_ERROR') console.error('[DB] The database does not exist yet. Open database/schema.sql in MySQL Workbench and run it (⚡), then start again.');
    else if (err.code === 'ER_ACCESS_DENIED_ERROR') console.error('[DB] Wrong DB_USER / DB_PASSWORD in ftb_be/.env.');
    else console.error('[DB] Is MySQL running? Check DB_HOST / DB_PORT in ftb_be/.env.');
    process.exit(1);
  }
  await applySchema();
  await migrateMatchIds();
  await settings.load();
  await maintenance.load();
  console.log(`[DB] Connected to MySQL ${where}`);
  await initAppStorage();
  await initAdStorage();
  // Where the RapidAPI key comes from (never the key itself), so a missing one is obvious in the log.
  const keySource = settings.isOverridden('RAPIDAPI_KEY') ? 'admin settings (database)' : settings.envValue('RAPIDAPI_KEY') ? '.env' : null;
  if (keySource) console.log(`[RapidAPI] Key loaded from ${keySource}`);
  else console.warn('[RapidAPI] No key: RAPIDAPI_KEY is empty in .env and none is saved in /admin/settings — the site will show no matches.');
}

async function startServer() {
  await connectDatabase();
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  // Socket.IO shares the HTTP server; the fixtures feed is pushed over it.
  const httpServer = http.createServer(app);
  // An APK upload from the admin console can take minutes on a slow uplink;
  // Node's default (5 min for a whole request) would cut it off. Headers still
  // have to arrive within headersTimeout, so slow-header attacks stay blocked.
  httpServer.requestTimeout = 30 * 60 * 1000;
  attachFeedHub(httpServer);

  app.disable('x-powered-by');
  // Versioned base path: /api/v1/… is the same API as /api/… (the unversioned
  // paths stay for app builds already installed). New clients use /api/v1.
  // The contract is in openapi.yaml.
  app.use((req, _res, next) => {
    if (req.url === '/api/v1' || req.url.startsWith('/api/v1/') || req.url.startsWith('/api/v1?')) req.url = '/api' + req.url.slice(7);
    next();
  });
  // The separate honeypot server reports here (server/honeypotIngest.ts). Its
  // own signed raw-body parser, so it comes before express.json.
  app.use('/api/honeypot', honeypotRouter);
  app.use(express.json({ limit: '100kb' }));
  // The website runs on its own origin (e.g. http://localhost:5173), so the
  // browser needs CORS headers to call this API. Must come before the routes.
  app.use(corsMiddleware);

  // Baseline hardening for every response: no MIME sniffing, no framing by
  // other sites (clickjacking), no full URLs leaked in Referer headers, and a
  // CSP that lets nothing run if a response is ever opened as a page (this
  // server only answers JSON and files). HSTS once it is served over HTTPS.
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    // Behind a proxy (TRUST_PROXY=true) the proxy terminates TLS and says so in X-Forwarded-Proto.
    const https = req.secure || (process.env.TRUST_PROXY === 'true' && req.get('x-forwarded-proto') === 'https');
    if (https) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });
  // The trap (server/trap.ts): blocked IPs are refused here, and bait
  // addresses (/.env, /.git/config, /wp-login.php, …) get fake files whose
  // fake credentials are tripwires. Before every real route.
  app.use(trap.trapMiddleware(trustedIp));
  app.use('/api', trap.tripwireMiddleware);

  // Account and admin answers must never sit in a browser or proxy cache.
  app.use(['/api/auth', '/api/admin', '/api/me', '/api/watch'], (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Every API request is counted for Admin → Activity → API calls, by route
  // pattern (/api/matches/:id), once its answer is sent. CORS preflights are not.
  app.use('/api', (req, res, next) => {
    if (req.method === 'OPTIONS') return next();
    res.on('finish', () => {
      // The matched route, or for one answered earlier (rate limit, 404) the first two segments.
      const endpoint = req.route?.path
        ? `${req.baseUrl}${req.route.path}`
        : `/${req.originalUrl.split('?')[0].split('/').filter(Boolean).slice(0, 2).join('/')}${res.statusCode === 404 ? ' (not found)' : ''}`;
      apiCalls.countIncoming(endpoint, requestClient(req), res.statusCode);
      monitor.recordResponse(res.statusCode);
    });
    next();
  });

  // Maintenance mode (server/maintenance.ts): the one public answer while it
  // is on, and 503 for everything else except sign-in and /api/admin.
  app.get('/api/maintenance', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(maintenance.publicView());
  });
  // Liveness for uptime monitors and the load balancer: answers 200 while the
  // process and MySQL respond, 503 otherwise. No details that help an attacker.
  app.get('/api/health', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await pool.query('SELECT 1');
      res.json({ ok: true, version: API_VERSION, uptime_s: Math.round(process.uptime()) });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use('/api', maintenance.enforce);

  // Stream relay for the website (server/streams/relay.ts). Ahead of the rate
  // limit and presence: a playing video fetches a segment every few seconds,
  // and only links handed out by /api/matches/:id/streams can be relayed.
  app.use('/api/relay', relayRouter);

  // Per-IP cap on the whole API (RATE_LIMIT_PER_MIN, see server/rateLimit.ts).
  app.use('/api', rateLimit);

  // Every API call also stamps the caller into the admin Overview's presence count.
  app.use('/api', (req, res, next) => {
    presence.touch(
      clientIp(req.headers, req.socket.remoteAddress),
      req.originalUrl.split('?')[0],
      req.get('user-agent') ?? '',
      req.get('cf-ipcountry'),
      presence.clientKind(req.get('x-goalstream-client')),   // the mobile app tags its calls
    );
    // Daily unique visitors (web / app / signed in) for the admin analytics.
    const ip = trustedIp(req);
    const client = requestClient(req);
    if (req.get('authorization')) void authOf(req).then((a) => stats.visit(ip, client, a?.user.id));
    else stats.visit(ip, client);
    next();
  });

  // Accounts and the admin console. Everything below them stays public.
  app.use('/api/auth', authRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/me', meRouter);
  app.use('/api/watch', watchRouter);
  // Android app releases: the in-app update check and the APK downloads.
  app.use('/api', appsPublicRouter);
  // Our own ads: what to show, the files, click and impression counts.
  app.use('/api', adsPublicRouter);

  // Crash reports from the app and the website (Admin → Activity → Crashes).
  // Anonymous; the body is scrubbed of emails, tokens and query strings.
  // Anonymous, so capped per address: a real app or page sends a handful at most,
  // and a flood would fill the table and set off false crash alerts.
  const crashLimiter = createLimiter({ windowMs: 60 * 60 * 1000, max: 30, message: 'Too many crash reports from this address.' });
  app.post('/api/crash', crashLimiter, async (req, res) => {
    const b = req.body ?? {};
    const platform = ['android', 'ios', 'web'].includes(b.platform) ? b.platform : null;
    const message = typeof b.message === 'string' ? b.message.trim() : '';
    if (!platform || !message) return res.status(422).json({ detail: 'platform and message are required' });
    await crashes.record({
      platform, message,
      stack: typeof b.stack === 'string' ? b.stack : null,
      app_version: typeof b.app_version === 'string' ? b.app_version : null,
      os_version: typeof b.os_version === 'string' ? b.os_version : null,
      fatal: b.fatal === true,
    }).catch((e) => console.warn('[Crash] Could not store report:', e.message));
    res.status(204).end();
  });

  // Feed health — whether matches can load. The upstream details (key,
  // host, error text) are only in the admin console.
  app.get('/api/status', async (req, res) => {
    res.json(publicStatus(await rapidApiService.getStatus(), requestClient(req)));
  });

  // Matches list: /api/matches?status=live|upcoming|all&league=...&search=...
  app.get('/api/matches', async (req, res) => {
    try {
      const status = req.query.status as 'live' | 'upcoming' | 'all' | undefined;
      const league = req.query.league as string | undefined;
      const search = req.query.search as string | undefined;

      await sendCachedJson(res, req.originalUrl, 2000, async () => publicMatches(await rapidApiService.getMatches({ status, league, search })));
    } catch (err: any) {
      console.error('Error fetching matches:', err);
      res.status(500).json({ error: 'Failed to fetch matches' });
    }
  });

  // Single match details
  app.get('/api/matches/:id', async (req, res) => {
    try {
      const match = await rapidApiService.getMatchById(req.params.id);
      if (!match) {
        return res.status(404).json({ error: 'Match not found' });
      }
      // A finished match carries its highlight once one is found (server/matchHighlights.ts),
      // when it plays in the viewer's country.
      let highlight = match.status === 'FINISHED' ? highlightForMatch(match.id) : null;
      if (highlight) {
        const cf = req.headers['cf-ipcountry'];
        highlight = highlightForMatch(match.id, await presence.countryCode(clientIp(req.headers, req.socket.remoteAddress), Array.isArray(cf) ? cf[0] : cf));
      }
      res.json({ ...publicMatch(match), highlight });
    } catch (err: any) {
      console.error(`Error fetching match ${req.params.id}:`, err);
      res.status(500).json({ error: 'Failed to fetch match details' });
    }
  });

  // Streaming links for a match — the only place stream URLs are handed out,
  // and where the daily watch limits apply (server/routes/watch.ts).
  app.get('/api/matches/:id/streams', (req, res, next) => {
    streamsHandler(req, res).catch(next);
  });

  // Leagues list, derived from the fixtures currently in the feed
  app.get('/api/leagues', async (req, res) => {
    try {
      await sendCachedJson(res, req.originalUrl, 2000, () => rapidApiService.getLeagues());
    } catch (err: any) {
      console.error('Error fetching leagues:', err);
      res.status(500).json({ error: 'Failed to fetch leagues' });
    }
  });

  // Single league with its fixtures (all statuses)
  app.get('/api/leagues/:id', async (req, res) => {
    try {
      const league = await rapidApiService.getLeagueById(req.params.id);
      if (!league) return res.status(404).json({ error: 'League not found' });
      const matches = await rapidApiService.getMatches({ status: 'all', league: league.id });
      res.json({ ...league, matches: publicMatches(matches) });
    } catch (err: any) {
      console.error(`Error fetching league ${req.params.id}:`, err);
      res.status(500).json({ error: 'Failed to fetch league' });
    }
  });

  // Fixtures for one league: /api/leagues/:id/matches?status=live|upcoming|all
  app.get('/api/leagues/:id/matches', async (req, res) => {
    try {
      const status = (req.query.status as 'live' | 'upcoming' | 'all' | undefined) ?? 'all';
      const league = await rapidApiService.getLeagueById(req.params.id);
      const matches = await rapidApiService.getMatches({ status, league: league?.id ?? req.params.id });
      res.json(publicMatches(matches));
    } catch (err: any) {
      console.error(`Error fetching matches for league ${req.params.id}:`, err);
      res.status(500).json({ error: 'Failed to fetch league matches' });
    }
  });

  // Teams list, derived from the fixtures in the feed
  app.get('/api/teams', async (req, res) => {
    try {
      await sendCachedJson(res, req.originalUrl, 2000, () => rapidApiService.getTeams(req.query.league as string | undefined));
    } catch (err: any) {
      console.error('Error fetching teams:', err);
      res.status(500).json({ error: 'Failed to fetch teams' });
    }
  });

  // Single team with its fixtures
  app.get('/api/teams/:id', async (req, res) => {
    try {
      const team = await rapidApiService.getTeamById(req.params.id);
      if (!team) {
        return res.status(404).json({ error: 'Team not found' });
      }
      const allMatches = await rapidApiService.getMatches({ status: 'all' });
      const teamMatches = allMatches.filter(m => m.homeTeam.id === team.id || m.awayTeam.id === team.id);
      res.json({ ...team, matches: publicMatches(teamMatches) });
    } catch (err: any) {
      console.error(`Error fetching team ${req.params.id}:`, err);
      res.status(500).json({ error: 'Failed to fetch team' });
    }
  });

  // Unified search endpoint
  app.get('/api/search', async (req, res, next) => {
    try {
      const q = (req.query.q as string || '').toLowerCase().trim();
      if (!q) {
        return res.json({ matches: [], teams: [], leagues: [] });
      }
      await sendCachedJson(res, `/api/search?q=${encodeURIComponent(q)}`, 2000, async () => {
        const allMatches = await rapidApiService.getMatches({ status: 'all' });
        const matchedMatches = allMatches.filter(
          m =>
            m.homeTeam.name.toLowerCase().includes(q) ||
            m.awayTeam.name.toLowerCase().includes(q) ||
            m.league.name.toLowerCase().includes(q) ||
            m.venue.toLowerCase().includes(q)
        );

        const matchedTeams = (await rapidApiService.getTeams()).filter(
          t =>
            t.name.toLowerCase().includes(q) ||
            t.shortName.toLowerCase().includes(q) ||
            t.leagueName.toLowerCase().includes(q)
        );

        const matchedLeagues = (await rapidApiService.getLeagues()).filter(
          l =>
            l.name.toLowerCase().includes(q) ||
            l.code.toLowerCase().includes(q) ||
            l.country.toLowerCase().includes(q)
        );

        return {
          matches: publicMatches(matchedMatches),
          teams: matchedTeams,
          leagues: matchedLeagues,
        };
      });
    } catch (err) {
      next(err);
    }
  });

  // Football headlines from the RSS feeds in NEWS_FEEDS: /api/news?q=...&source=...
  // `limit=n` keeps the newest n; `brief=1` leaves out the story text (the
  // breaking-news ticker needs only headlines).
  app.get('/api/news', async (req, res, next) => {
    try {
      const q = String(req.query.q ?? '').toLowerCase().trim();
      const source = String(req.query.source ?? '').trim();
      const limit = Math.max(0, Math.floor(Number(req.query.limit) || 0));
      const brief = req.query.brief === '1' || req.query.brief === 'true';
      // The feeds refresh every few minutes; 30 s of reuse spares the CPU on busy days.
      await sendCachedJson(res, `/api/news?${new URLSearchParams({ q, source, limit: String(limit), brief: String(brief) })}`, 30_000, async () => {
        const all = await getNews();
        let items = all.filter((n) =>
          (!source || n.source === source) &&
          (!q || n.title.toLowerCase().includes(q) || n.summary.toLowerCase().includes(q)));
        if (limit) items = items.slice(0, limit);
        if (brief) items = items.map((n) => ({ ...n, summary: '', body: '' }));
        return { sources: [...new Set(all.map((n) => n.source))], items };
      });
    } catch (err) {
      next(err);
    }
  });

  // The last seven days of match highlights (HIGHLIGHT_CHANNELS): /api/highlights?competition=...
  app.get('/api/highlights', async (req, res, next) => {
    try {
      const competition = String(req.query.competition ?? '').trim();
      // Only what plays where the viewer is (owners limit many clips to a few countries).
      const cf = req.headers['cf-ipcountry'];
      const country = await presence.countryCode(clientIp(req.headers, req.socket.remoteAddress), Array.isArray(cf) ? cf[0] : cf);
      const all = await getHighlights(country);
      const competitions = [...new Set(all.map((h) => h.competition))];
      // Per viewer's country, so not for shared caches.
      res.set('Cache-Control', 'private, max-age=300');
      res.json({ competitions, items: competition ? all.filter((h) => h.competition === competition) : all });
    } catch (err) {
      next(err);
    }
  });

  // A plain landing response, so opening the server URL shows it is up.
  app.get('/', (_req, res) => {
    res.json({ name: 'GoalStream API', ok: true });
  });

  // Unknown routes answer a bare JSON 404 — never the framework's HTML page,
  // which would say what the server runs on.
  app.use((_req, res) => {
    res.status(404).json({ detail: 'Not found' });
  });

  // Anything that throws (e.g. MySQL briefly unreachable) answers JSON too.
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[API] Unhandled error:', err?.message ?? err);
    if (res.headersSent) return;
    const status = err?.type === 'entity.parse.failed' ? 400 : 500;
    res.status(status).json({ detail: status === 400 ? 'Invalid JSON body' : 'Something went wrong on the server' });
  });

  stats.startJobs(() => presence.snapshot().online);
  apiCalls.startJobs();
  // The only caller of RapidAPI: full list every FEED_REFRESH_SECONDS, live
  // scores only while someone is watching (server/rapidApi.ts). Everything
  // below reads the stored copy.
  rapidApiService.start();
  monitor.start();
  // Registers fixtures and their stream links for Admin → Streams (server/streams/streamCenter.ts).
  streamCenter.start();
  // Finds each finished fixture's highlight on YouTube (YOUTUBE_API_KEY) and keeps it in MySQL.
  matchHighlights.start();
  trap.start();
  securityAlerts.start();

  // 127.0.0.1 by default: only Caddy on this machine can reach the API, so
  // the port is never open to the internet even without a firewall.
  // HOST=0.0.0.0 for testing from a phone on your Wi-Fi.
  const HOST = (process.env.HOST || '127.0.0.1').trim();
  httpServer.listen(PORT, HOST, () => {
    console.log(`[GoalStream] API running on http://${HOST}:${PORT}`);
    if (HOST !== '127.0.0.1' && HOST !== 'localhost' && process.env.NODE_ENV === 'production') {
      console.warn(`[GoalStream] HOST=${HOST}: the API port is reachable from other machines. In production keep HOST=127.0.0.1 behind Caddy.`);
    }
    console.log(`[GoalStream] Browsers allowed from: ${allowedOrigins().join(', ') || '(none — set CORS_ORIGINS)'}`);
    if (allowedOrigins().includes('*')) console.warn('[GoalStream] CORS_ORIGINS=* lets any website call this API. List your site instead before going live.');
    if (lanAllowed() && HOST === '0.0.0.0') printLanAddresses(PORT);
    else console.log('[GoalStream] Private-network origins are not allowed (production mode).');
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
