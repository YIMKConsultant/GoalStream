import { Router, type NextFunction, type Request, type Response } from 'express';
import { authOf, requestClient, trustedIp } from '../auth.js';
import { audit } from '../db/events.js';
import { createLimiter } from '../rateLimit.js';
import { publicBaseUrl } from '../releases/releases.js';
import * as ads from '../ads/ads.js';
import { AdError, isPlacement, type Platform } from '../ads/ads.js';
import { placementCatalog } from '../ads/placements.js';
import { parseRange } from '../timeRange.js';

/**
 * FTB's own ads over HTTP (the rules, files and counters live in server/ads/ads.ts).
 *
 *   public  GET    /api/ads?platform=web|app                    slot catalog + running ads for this viewer, by placement
 *           GET    /api/ads/placement/:placement?platform=…     the ads for one placement, in a weighted-random order
 *           GET    /api/ads/media/:id?v=…                       a running ad's banner (cached for good)
 *           GET    /api/ads/:id/click?platform=…&placement=…    counts a click, then redirects to the advertiser
 *           POST   /api/ads/impressions                         { platform, items: [{ id, placement }] } — ads that were seen
 *
 *   admin   GET    /api/admin/ads?q=&status=&placement=&platform=   campaigns, with totals and the placement catalog
 *   (inside GET    /api/admin/ads/stats?range=24h&ad_id=            impressions / clicks / CTR per bar, placement, platform, ad
 *                  (range=1h|12h|24h|7d|30d|90d|365d, or from=…&to=… ISO, or the older days=N — server/timeRange.ts)
 *   /api/   POST   /api/admin/ads/upload?name=x.png                 raw image body → checked, waiting to be used
 *   admin)  POST   /api/admin/ads                                   create a campaign
 *           GET    /api/admin/ads/:id                               one campaign
 *           PUT    /api/admin/ads/:id                               update a campaign (only the fields sent)
 *           PATCH  /api/admin/ads/:id/status                        { active } — switch on / off
 *           DELETE /api/admin/ads/:id                               delete the campaign, its stats and (if unused) its file
 *           GET    /api/admin/ads/:id/media                         the banner of any campaign, running or not
 *
 * Signed-in viewers send their bearer token as usual; that is how ad-free
 * roles (ADS_FREE_ROLES) get an empty answer.
 */

const route = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch((err) => {
      if (err instanceof AdError) {
        if (!res.headersSent) res.status(err.status).json({ detail: err.message });
        return;
      }
      next(err);
    });
  };

/** ?platform= when given, otherwise what the client says it is (the app tags its calls). */
const platformOf = (req: Request, raw: unknown): Platform =>
  ads.parsePlatform(raw) ?? (requestClient(req) === 'mobile' ? 'app' : 'web');

const roleOf = async (req: Request) => (await authOf(req))?.user.role ?? 'guest';

// A page reports its impressions every few seconds, and a person clicks an ad
// now and then; much more than that from one address is a script.
const MAX_ITEMS_PER_BATCH = 50;
const impressionLimiter = createLimiter({ windowMs: 60_000, max: 120, message: 'Too many ad reports from this address.' });
const clickLimiter = createLimiter({ windowMs: 60_000, max: 60, message: 'Too many ad clicks from this address.' });

// ── Public ──────────────────────────────────────────────────────────────────

export const adsPublicRouter = Router();

/** Per viewer (ad-free roles get nothing), so private — but a minute of reuse is fine. */
function viewerCache(res: Response) {
  res.setHeader('Cache-Control', 'private, max-age=60');
  res.setHeader('Vary', 'Authorization, X-GoalStream-Client');
}

adsPublicRouter.get('/ads', route(async (req, res) => {
  viewerCache(res);
  res.json(await ads.configFor(await roleOf(req), platformOf(req, req.query.platform), publicBaseUrl(req)));
}));

adsPublicRouter.get('/ads/placement/:placement', route(async (req, res) => {
  const placement = req.params.placement;
  if (!isPlacement(placement)) return res.status(404).json({ detail: 'Unknown placement' });
  viewerCache(res);
  const slot = placementCatalog().find((p) => p.id === placement)!;
  const list = await ads.eligibleFor(placement, await roleOf(req), platformOf(req, req.query.platform), publicBaseUrl(req));
  res.json({ placement, format: slot.format, width: slot.width, height: slot.height, ads: list });
}));

/** Only banners of running campaigns are public; a paused or future campaign's artwork stays private. */
adsPublicRouter.get('/ads/media/:id', route(async (req, res) => {
  const id = Number(req.params.id);
  const ad = (await ads.running()).find((a) => a.id === id);
  if (!ad) return res.status(404).json({ detail: 'Ad not found' });
  await ads.streamMedia(req, res, ad, { cache: true });
}));

adsPublicRouter.get('/ads/:id/click', clickLimiter, route(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ad = await ads.findAd(req.params.id);
  const target = ad ? ads.safeClickUrl(ad.click_url) : null;
  if (!ad || !target) return res.status(404).json({ detail: 'This ad link is no longer available' });
  // Only clicks on running ads by people count; a stale link still takes people where it promised.
  const isRunning = (await ads.running()).some((a) => a.id === ad.id);
  const placement = isPlacement(req.query.placement) ? req.query.placement : null;
  if (isRunning && !ads.isBot(req.get('user-agent'))) ads.countClick(ad, platformOf(req, req.query.platform), placement, trustedIp(req));
  res.redirect(302, target);
}));

adsPublicRouter.post('/ads/impressions', impressionLimiter, route(async (req, res) => {
  const body = req.body ?? {};
  if (!Array.isArray(body.items)) return res.status(422).json({ detail: 'items must be a list of { id, placement }' });
  if (body.items.length > MAX_ITEMS_PER_BATCH) return res.status(422).json({ detail: `At most ${MAX_ITEMS_PER_BATCH} items per report` });
  if (ads.isBot(req.get('user-agent'))) return res.json({ counted: 0 });
  const items = body.items
    .map((it: any) => ({ id: Number(it?.id), placement: it?.placement }))
    .filter((it: any) => Number.isSafeInteger(it.id) && it.id > 0 && isPlacement(it.placement));
  const counted = await ads.countImpressions(items, platformOf(req, body.platform), trustedIp(req));
  res.json({ counted });
}));

// ── Admin (mounted inside adminRouter, so requireAdmin already ran) ─────────

export const adsAdminRouter = Router();

const log = (req: Request, action: string, id: number, details?: unknown) =>
  audit({ id: req.user!.id, username: req.user!.username }, action, { type: 'ad', id }, details, trustedIp(req));

async function adOr404(req: Request, res: Response) {
  const ad = await ads.findAd(req.params.id);
  if (!ad) res.status(404).json({ detail: 'Ad not found' });
  return ad;
}

adsAdminRouter.get('/', route(async (req, res) => {
  const { ads: list, counts } = await ads.list(req.query);
  res.json({
    ads: list,
    counts,
    placements: placementCatalog().map((p) => ({ ...p, enabled: ads.placementEnabled(p.id) })),
    ads_enabled: ads.adsEnabled(),
    max_upload_mb: +(ads.maxUploadBytes() / 1048576).toFixed(1),
  });
}));

const AD_PRESETS = ['1h', '12h', '24h', '7d', '30d', '90d', '365d'];

adsAdminRouter.get('/stats', route(async (req, res) => {
  const parsed = parseRange(req.query, { presets: AD_PRESETS });
  if (parsed.error !== null) return res.status(400).json({ detail: parsed.error });
  const adId = Number(req.query.ad_id);
  res.json(await ads.report(parsed.range, Number.isSafeInteger(adId) && adId > 0 ? adId : null));
}));

/** Body: the raw image (Content-Type image/png, image/jpeg, image/gif or image/webp). */
adsAdminRouter.post('/upload', route(async (req, res) => {
  const type = String(req.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (type && !type.startsWith('image/') && type !== 'application/octet-stream') {
    return res.status(415).json({ detail: 'Send the image file itself as the request body' });
  }
  if (type === 'image/svg+xml') return res.status(415).json({ detail: 'SVG images are not accepted — use PNG, JPEG, GIF or WebP' });
  res.status(201).json(await ads.receiveUpload(req, req.user!.id, String(req.query.name ?? 'banner')));
}));

adsAdminRouter.post('/', route(async (req, res) => {
  const { ad } = await ads.save(null, req.body ?? {}, req.user!.id);
  await log(req, 'ad.create', ad.id, { title: ad.title, advertiser: ad.advertiser, placements: ad.placements, platform: ad.platform, active: !!ad.active });
  res.status(201).json(await ads.detail(ad));
}));

adsAdminRouter.get('/:id', route(async (req, res) => {
  const ad = await adOr404(req, res);
  if (ad) res.json(await ads.detail(ad));
}));

adsAdminRouter.put('/:id', route(async (req, res) => {
  const existing = await adOr404(req, res);
  if (!existing) return;
  const { ad, fields } = await ads.save(existing, req.body ?? {}, req.user!.id);
  if (!fields.length) return res.status(422).json({ detail: 'Nothing to change' });
  await log(req, 'ad.update', ad.id, { title: ad.title, fields });
  res.json(await ads.detail(ad));
}));

adsAdminRouter.patch('/:id/status', route(async (req, res) => {
  const ad = await adOr404(req, res);
  if (!ad) return;
  const active = req.body?.active;
  if (typeof active !== 'boolean') return res.status(422).json({ detail: 'active must be true or false' });
  await ads.setActive(ad, active);
  await log(req, active ? 'ad.activate' : 'ad.deactivate', ad.id, { title: ad.title });
  res.json(await ads.detail((await ads.findAd(ad.id))!));
}));

adsAdminRouter.delete('/:id', route(async (req, res) => {
  const ad = await adOr404(req, res);
  if (!ad) return;
  await ads.remove(ad);
  await log(req, 'ad.delete', ad.id, { title: ad.title, advertiser: ad.advertiser });
  res.status(204).end();
}));

/**
 * The window one ad's tracking covers: ?range=all (its whole life), a preset,
 * ?from=…&to=…, or the older ?days=N|all (default 30 days).
 */
function trackingWindow(q: Record<string, unknown>) {
  if (q.range === 'all' || q.days === 'all') return { window: 'all' as const, error: null };
  const parsed = parseRange(q, { presets: AD_PRESETS });
  return parsed.error !== null ? { window: null, error: parsed.error } : { window: parsed.range, error: null };
}

/** One ad's full tracking: a bar per step, previous period, lifetime, placement × device. */
adsAdminRouter.get('/:id/tracking', route(async (req, res) => {
  const t = trackingWindow(req.query);
  if (t.error !== null) return res.status(400).json({ detail: t.error });
  const ad = await adOr404(req, res);
  if (ad) res.json(await ads.adTracking(ad, t.window));
}));

adsAdminRouter.get('/:id/tracking.csv', route(async (req, res) => {
  const t = trackingWindow(req.query);
  if (t.error !== null) return res.status(400).json({ detail: t.error });
  const ad = await adOr404(req, res);
  if (!ad) return;
  const period = t.window === 'all' ? 'all-time' : t.window.preset === 'custom'
    ? `${new Date(t.window.from).toISOString().slice(0, 16)}_${new Date(t.window.to).toISOString().slice(0, 16)}`.replace(/:/g, '')
    : t.window.preset;
  const name = `ad-${ad.id}-${ad.title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40) || 'tracking'}-${period}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(await ads.adTrackingCsv(ad, t.window));
}));

adsAdminRouter.get('/:id/media', route(async (req, res) => {
  const ad = await adOr404(req, res);
  if (ad) await ads.streamMedia(req, res, ad, { cache: false });
}));
