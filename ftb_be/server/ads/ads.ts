import crypto from 'crypto';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { Transform } from 'stream';
import { pipeline } from 'stream/promises';
import type { Request, Response } from 'express';
import { exec, one, query } from '../db/pool.js';
import { dataDir } from '../secretBox.js';
import { today } from '../db/watch.js';
import { barSql, barStarts, bucketOf, describeRange, makeRange, previousRange, resolutionFor, sqlTime, type Resolution, type TimeRange } from '../timeRange.js';
import * as settings from '../settingsStore.js';
import { readImageInfo, type ImageInfo } from './imageInfo.js';
import { FORMATS, PLACEMENTS, formatOf, isPlacement, placementCatalog, type Format, type Placement } from './placements.js';

export { PLACEMENTS, isPlacement, type Placement } from './placements.js';

/**
 * FTB's own ads — sold directly, uploaded in the admin console, served only
 * from here. No ad network or third-party SDK is involved anywhere.
 *
 * Storage. Every banner is a file under ADS_DIR (default data/ads), named by
 * its SHA-256 so a URL never changes meaning:
 *
 *   data/ads/
 *     .incoming/                     uploads not yet attached to an ad
 *     3f9a…c1.png
 *
 * Nothing serves that folder statically. Files are streamed from the path an
 * ad row names (GET /api/ads/media/:id), so only real ads can be fetched.
 *
 * Every rule about who sees which ad lives here, never in the clients. An ad
 * is delivered only when ads are switched on (ADS_ENABLED), its placement is
 * not switched off (ADS_DISABLED_PLACEMENTS), the viewer's role is not
 * ad-free (ADS_FREE_ROLES), the campaign is active and inside its dates, it
 * targets the asking platform, and its banner file and link are both valid.
 */

export class AdError extends Error {
  constructor(message: string, public status = 422) {
    super(message);
  }
}

export type Platform = 'web' | 'app';
export const parsePlatform = (raw: unknown): Platform | null => (raw === 'web' || raw === 'app' ? raw : null);

// ── Storage ─────────────────────────────────────────────────────────────────

export const storageDir = () => path.resolve(process.env.ADS_DIR || path.join(dataDir(), 'ads'));
export const incomingDir = () => path.join(storageDir(), '.incoming');

/** ADS_MAX_UPLOAD_MB in .env (default 50, and never more than 50). A ceiling, not a target. */
export const MAX_UPLOAD_MB = 50;
export const maxUploadBytes = () =>
  Math.max(0.1, Math.min(MAX_UPLOAD_MB, Number(process.env.ADS_MAX_UPLOAD_MB) || MAX_UPLOAD_MB)) * 1048576;

export async function initStorage(): Promise<void> {
  await fsp.mkdir(incomingDir(), { recursive: true });
  setInterval(() => void flushCounts(), FLUSH_MS).unref();
  const purge = () => void purgeSteps().catch((e) => console.warn('[Ads] Purge failed:', e?.message));
  setInterval(purge, 24 * 3600_000).unref();
  setTimeout(purge, 120_000).unref();
  console.log(`[Ads] Ad files are stored in ${storageDir()}`);
}

/** Absolute path of an ad's file; a row can never point outside the storage folder. */
export function mediaPathOf(ad: Pick<AdRow, 'media_path'>): string {
  const root = storageDir();
  const resolved = path.resolve(root, ad.media_path);
  if (!resolved.startsWith(root + path.sep)) throw new AdError('Stored ad path is outside the storage folder', 500);
  return resolved;
}

const fileExists = (ad: Pick<AdRow, 'media_path'>) =>
  fsp.access(mediaPathOf(ad)).then(() => true, () => false);

const removeQuietly = (file: string) => fsp.rm(file, { force: true }).catch(() => {});

// ── Rows ────────────────────────────────────────────────────────────────────

export interface AdRow {
  id: number;
  title: string;
  advertiser: string | null;
  description: string | null;
  media_path: string;
  media_type: 'image' | 'video';
  mime_type: string;
  file_size: number;
  sha256: string;
  width: number | null;
  height: number | null;
  click_url: string | null;
  placements: string;
  platform: Platform | 'both';
  weight: number;
  priority: number;
  starts_at: Date;
  ends_at: Date | null;
  active: number;
  created_by: number | null;
  created_at: Date;
  updated_at: Date;
}

// ── Priority ────────────────────────────────────────────────────────────────

/**
 * Three tiers. When several campaigns share a slot, the slot rotates between
 * them in a shuffled order (the clients' AdDeck), and the tier sets each
 * one's share of the turns: a high ad gets twice a normal one's, a max ad four times.
 */
export const PRIORITIES = ['normal', 'high', 'max'] as const;
export type Priority = (typeof PRIORITIES)[number];
const WEIGHTS: Record<Priority, number> = { normal: 1, high: 2, max: 4 };

/** Stored as 0 / 1 / 2; anything above 2 (the old 0–1000 scale) counts as max. */
const tierOf = (n: number): number => Math.max(0, Math.min(PRIORITIES.length - 1, Math.trunc(n) || 0));
export const priorityName = (n: number): Priority => PRIORITIES[tierOf(n)];
export const weightOf = (n: number): number => WEIGHTS[priorityName(n)];

/** 'normal' | 'high' | 'max', or the stored number 0 / 1 / 2. */
function parsePriority(raw: unknown): number {
  const s = String(raw ?? 'normal').trim().toLowerCase();
  const byName = PRIORITIES.indexOf(s as Priority);
  if (byName >= 0) return byName;
  if (/^[0-2]$/.test(s)) return Number(s);
  throw new AdError('Priority must be normal, high or max');
}

const normalise = (r: AdRow): AdRow => ({ ...r, id: Number(r.id), priority: tierOf(Number(r.priority ?? 0)) });

export async function findAd(raw: unknown): Promise<AdRow | null> {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const row = await one<AdRow>('SELECT * FROM ads WHERE id = ?', [id]);
  return row ? normalise(row) : null;
}

export const placementsOf = (ad: Pick<AdRow, 'placements'>): Placement[] =>
  ad.placements.split(',').map((p) => p.trim()).filter(isPlacement);

/** A link we are willing to send people to: http(s) only, no credentials in it. */
export function safeClickUrl(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  if (!s || s.length > 2000) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    if (!u.hostname.includes('.') && u.hostname !== 'localhost') return null;
    return u.href;
  } catch {
    return null;
  }
}

// ── Running campaigns ───────────────────────────────────────────────────────

// The running ads change only when an admin edits one or a start/end time
// passes, so they are read from MySQL at most every CACHE_MS — and again the
// moment the next campaign starts or ends. Admin routes call changed() so an
// edit shows at once.
const CACHE_MS = 30_000;
let cache: { rows: AdRow[]; until: number } | null = null;

export const changed = () => { cache = null; };

/**
 * Campaigns that may be delivered right now: active, inside their dates, an
 * image ad, with a valid link and a banner file that is really on disk.
 */
export async function running(): Promise<AdRow[]> {
  if (cache && Date.now() < cache.until) return cache.rows;
  const now = Date.now();
  const next = await one<{ at: Date | null }>('SELECT MIN(starts_at) AS at FROM ads WHERE active = 1 AND starts_at > UTC_TIMESTAMP()');
  const rows = (await query<AdRow>(
    `SELECT * FROM ads
     WHERE active = 1 AND media_type = 'image'
       AND starts_at <= UTC_TIMESTAMP() AND (ends_at IS NULL OR ends_at > UTC_TIMESTAMP())
     ORDER BY priority DESC, id`)).map(normalise);
  const ok: AdRow[] = [];
  for (const ad of rows) {
    if (!safeClickUrl(ad.click_url)) continue;
    if (!(await fileExists(ad))) {
      console.warn(`[Ads] Ad ${ad.id} is running but its file is missing (${ad.media_path}) — not delivered`);
      continue;
    }
    ok.push(ad);
  }
  const boundaries = [now + CACHE_MS, ...rows.map((r) => (r.ends_at ? new Date(r.ends_at).getTime() : Infinity))];
  if (next?.at) boundaries.push(new Date(next.at).getTime());
  cache = { rows: ok, until: Math.min(...boundaries) };
  return ok;
}

// ── Who sees ads ────────────────────────────────────────────────────────────

export type ViewerRole = 'guest' | 'user' | 'superuser' | 'admin';

export const adsEnabled = () => settings.get('ADS_ENABLED').toLowerCase() !== 'false';

const listSetting = (key: string) => new Set(
  settings.get(key).toLowerCase().split(',').map((r) => r.trim()).filter((r) => r && r !== 'none'),
);

export const adFreeRoles = () => listSetting('ADS_FREE_ROLES');
export const disabledPlacements = () => listSetting('ADS_DISABLED_PLACEMENTS');
export const placementEnabled = (p: Placement) => !disabledPlacements().has(p);

export const seesAds = (role: ViewerRole) => adsEnabled() && !adFreeRoles().has(role);

/** How often the pop-up placement may appear, and how soon it can be closed. */
export function popupRules() {
  const everySeconds = Number(settings.get('ADS_POPUP_EVERY_SECONDS')) || 600;
  return {
    every_seconds: everySeconds,
    /** For app builds from before every_seconds (they read whole minutes, at least 1). */
    every_minutes: Math.max(1, Math.round(everySeconds / 60)),
    close_after_seconds: Number(settings.get('ADS_POPUP_CLOSE_AFTER_SECONDS')) || 0,
  };
}

// ── Delivery ────────────────────────────────────────────────────────────────

export const mediaPathFor = (ad: Pick<AdRow, 'id' | 'sha256'>) => `/api/ads/media/${ad.id}?v=${ad.sha256.slice(0, 12)}`;
export const clickPathFor = (ad: Pick<AdRow, 'id'>, platform: Platform, placement: Placement) =>
  `/api/ads/${ad.id}/click?platform=${platform}&placement=${placement}`;

/** An ad as the website / app sees it — never the storage path, the raw link or the notes. */
export function publicAdJson(ad: AdRow, platform: Platform, placement: Placement, baseUrl: string) {
  const media = mediaPathFor(ad);
  const click = clickPathFor(ad, platform, placement);
  const f = FORMATS[formatOf(placement)];
  return {
    id: ad.id,
    title: ad.title,
    advertiser: ad.advertiser,
    format: formatOf(placement),
    width: f.width,
    height: f.height,
    image_path: media,
    image_url: `${baseUrl}${media}`,
    click_path: click,
    click_url: `${baseUrl}${click}`,
    /** How often the slot picks this ad when it rotates (normal 1, high 2, max 4). */
    weight: weightOf(ad.priority),
  };
}
export type PublicAd = ReturnType<typeof publicAdJson>;

/**
 * A fresh weighted-random order each time: higher tiers tend to come first,
 * but every campaign gets its turn. (Weighted shuffle: sort by u^(1/weight).)
 */
function byPriority(ads: AdRow[]): AdRow[] {
  return ads
    .map((ad) => ({ ad, key: Math.random() ** (1 / weightOf(ad.priority)) }))
    .sort((a, b) => b.key - a.key)
    .map((x) => x.ad);
}

/** The ads one placement shows this viewer, in the order the slots should use them. */
export async function eligibleFor(placement: Placement, role: ViewerRole, platform: Platform, baseUrl: string): Promise<PublicAd[]> {
  if (!seesAds(role) || !placementEnabled(placement)) return [];
  const ads = (await running()).filter((ad) =>
    (ad.platform === 'both' || ad.platform === platform) && placementsOf(ad).includes(placement));
  return byPriority(ads).map((ad) => publicAdJson(ad, platform, placement, baseUrl));
}

/** Everything a client needs in one call: the slot catalog and the ads for every placement. */
export async function configFor(role: ViewerRole, platform: Platform, baseUrl: string) {
  const enabled = seesAds(role);
  const ads: Partial<Record<Placement, PublicAd[]>> = {};
  if (enabled) {
    for (const p of placementCatalog()) {
      const list = await eligibleFor(p.id, role, platform, baseUrl);
      if (list.length) ads[p.id] = list;
    }
  }
  return {
    enabled,
    placements: placementCatalog().map(({ id, format, width, height }) => ({ id, format, width, height, enabled: enabled && placementEnabled(id) })),
    ads,
    popup: popupRules(),
  };
}

// ── Counters ────────────────────────────────────────────────────────────────

// Impressions arrive in small batches from every open page; they are summed
// in memory and written every FLUSH_MS, one upsert per ad/platform/placement
// per day (ad_stats, kept for good) and per 5-minute step (ad_stat_buckets,
// kept RETENTION_DAYS, so any window — the last hour, a custom time — is
// exact), instead of one write per request. No viewer is stored.
const FLUSH_MS = 10_000;
const pending = new Map<string, { impressions: number; clicks: number }>();
const pendingSteps = new Map<string, { impressions: number; clicks: number }>();

function bump(adId: number, platform: Platform, placement: Placement | '', field: 'impressions' | 'clicks') {
  for (const [map, key] of [
    [pending, `${adId}|${today()}|${platform}|${placement}`],
    [pendingSteps, `${adId}|${bucketOf(Date.now())}|${platform}|${placement}`],
  ] as const) {
    const p = map.get(key) ?? { impressions: 0, clicks: 0 };
    p[field] += 1;
    map.set(key, p);
  }
}

export async function flushCounts(): Promise<void> {
  if (!pending.size && !pendingSteps.size) return;
  const take = (map: Map<string, { impressions: number; clicks: number }>) => {
    const rows = [...map.entries()].map(([key, c]) => {
      const [id, when, platform, placement] = key.split('|');
      return { id: Number(id), when, platform, placement, ...c };
    });
    map.clear();
    return rows;
  };
  let daily = take(pending);
  let steps = take(pendingSteps);
  try {
    // Counts for an ad deleted since they were taken are dropped, so the
    // rest of the batch is not lost to the foreign key.
    const ids = [...new Set([...daily, ...steps].map((b) => b.id))];
    const alive = new Set((await query<{ id: number }>('SELECT id FROM ads WHERE id IN (?)', [ids])).map((r) => Number(r.id)));
    daily = daily.filter((b) => alive.has(b.id));
    steps = steps.filter((b) => alive.has(b.id));
    if (daily.length) {
      await exec(
        `INSERT INTO ad_stats (ad_id, day, platform, placement, impressions, clicks) VALUES ${daily.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}
         ON DUPLICATE KEY UPDATE impressions = impressions + VALUES(impressions), clicks = clicks + VALUES(clicks)`,
        daily.flatMap((b) => [b.id, b.when, b.platform, b.placement, b.impressions, b.clicks]),
      );
    }
    if (steps.length) {
      await exec(
        `INSERT INTO ad_stat_buckets (ad_id, bucket, platform, placement, impressions, clicks) VALUES ${steps.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}
         ON DUPLICATE KEY UPDATE impressions = impressions + VALUES(impressions), clicks = clicks + VALUES(clicks)`,
        steps.flatMap((b) => [b.id, sqlTime(Number(b.when)), b.platform, b.placement, b.impressions, b.clicks]),
      );
      if (stepsSince === null) stepsSince = undefined;   // look again: there is data now
    }
  } catch (err: any) {
    console.warn('[Ads] Could not save ad counts:', err?.message);
  }
}

/** Delete 5-minute ad counts older than RETENTION_DAYS (the daily ones are kept). */
export async function purgeSteps(): Promise<void> {
  const n = Number(process.env.RETENTION_DAYS);
  const days = Number.isInteger(n) && n >= 7 ? n : 90;
  await exec('DELETE FROM ad_stat_buckets WHERE bucket < UTC_TIMESTAMP() - INTERVAL ? DAY', [days]);
  stepsSince = undefined;
}

// When the 5-minute ad counts start (null: none yet).
let stepsSince: number | null | undefined;
async function stepsDetailSince(): Promise<number | null> {
  if (stepsSince === undefined || stepsSince === null) {
    const r = await one<{ t: Date | string | null }>('SELECT MIN(bucket) AS t FROM ad_stat_buckets');
    stepsSince = r?.t ? new Date(typeof r.t === 'string' ? r.t.replace(' ', 'T') + 'Z' : r.t).getTime() : null;
  }
  return stepsSince;
}

// Crawlers, link previews and headless browsers are not people seeing an ad.
const BOT_UA = /bot\b|bot\/|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|embedly|curl\/|wget\/|python-requests|httpclient|okhttp\/[0-3]\./i;
export const isBot = (ua: string | undefined) => !ua || BOT_UA.test(ua);

// One address seeing the same ad in the same slot counts once per window:
// a page re-rendering, a reload loop or a script replaying reports does not
// inflate the numbers. Kept in memory only — nothing is written about the viewer.
const IMPRESSION_DEDUPE_MS = 30_000;
const CLICK_DEDUPE_MS = 10_000;
const seen = new Map<string, number>();

function firstWithin(windowMs: number, key: string): boolean {
  const now = Date.now();
  if (now - (seen.get(key) ?? 0) < windowMs) return false;
  seen.set(key, now);
  if (seen.size > 100_000) {
    for (const [k, at] of seen) if (now - at > IMPRESSION_DEDUPE_MS) seen.delete(k);
    if (seen.size > 100_000) seen.clear();
  }
  return true;
}

export interface ImpressionItem { id: number; placement: Placement }

/** Counts impressions of ads that are running in that placement; anything else is ignored. Returns how many counted. */
export async function countImpressions(items: ImpressionItem[], platform: Platform, ip: string): Promise<number> {
  const live = new Map((await running()).map((a) => [a.id, a]));
  let n = 0;
  for (const { id, placement } of items) {
    const ad = live.get(id);
    if (!ad || !placementsOf(ad).includes(placement)) continue;
    if (!firstWithin(IMPRESSION_DEDUPE_MS, `i|${ip}|${id}|${placement}`)) continue;
    bump(id, platform, placement, 'impressions');
    n += 1;
  }
  return n;
}

export function countClick(ad: AdRow, platform: Platform, placement: Placement | null, ip: string): boolean {
  const where = placement && placementsOf(ad).includes(placement) ? placement : '';
  if (!firstWithin(CLICK_DEDUPE_MS, `c|${ip}|${ad.id}`)) return false;
  bump(ad.id, platform, where, 'clicks');
  return true;
}

// ── Media ───────────────────────────────────────────────────────────────────

/** Streams an ad's file. The path comes from the row, never from the request. */
export async function streamMedia(req: Request, res: Response, ad: AdRow, opts: { cache: boolean }): Promise<void> {
  let file: string;
  let size: number;
  try {
    file = mediaPathOf(ad);
    size = (await fsp.stat(file)).size;
  } catch {
    console.error(`[Ads] Ad file missing on disk: ad ${ad.id} (${ad.media_path})`);
    res.status(404).json({ detail: 'Ad file not found' });
    return;
  }

  res.setHeader('Content-Type', ad.mime_type);
  // The public URL carries the file's hash (?v=), so a cached copy is never stale.
  res.setHeader('Cache-Control', opts.cache ? 'public, max-age=31536000, immutable' : 'no-store');
  res.setHeader('ETag', `"${ad.sha256}"`);
  res.setHeader('Content-Length', size);
  // Loaded as <img> by the website on its own origin.
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");

  if (req.get('if-none-match') === `"${ad.sha256}"`) { res.status(304).end(); return; }
  if (req.method === 'HEAD') { res.end(); return; }
  await pipeline(fs.createReadStream(file), res).catch(() => null);   // a closed tab is not an error
}

// ── Uploads (admin) ─────────────────────────────────────────────────────────

/**
 * An upload is checked and parked in .incoming until an ad is saved with its
 * id, so the admin sees the size problems before filling in the rest.
 */
interface Staged extends ImageInfo {
  id: string;
  size: number;
  sha256: string;
  fileName: string;
  uploadedBy: number;
  createdAt: number;
}

const STAGED_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_STAGED = 30;
const isStagedId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
const stagedFile = (id: string) => path.join(incomingDir(), `${id}.img`);
const stagedMeta = (id: string) => path.join(incomingDir(), `${id}.json`);

async function readStaged(id: unknown): Promise<Staged | null> {
  if (!isStagedId(id)) return null;
  try {
    const s = JSON.parse(await fsp.readFile(stagedMeta(id), 'utf8')) as Staged;
    if (Date.now() - s.createdAt > STAGED_TTL_MS) { await discardStaged(id); return null; }
    return s;
  } catch {
    return null;
  }
}

async function discardStaged(id: string): Promise<void> {
  await removeQuietly(stagedFile(id));
  await removeQuietly(stagedMeta(id));
}

/** Keeps the waiting room small: expired uploads go, and only the newest few stay. */
async function makeRoom(): Promise<void> {
  const names = await fsp.readdir(incomingDir()).catch(() => [] as string[]);
  const entries = await Promise.all(names.filter((n) => n.endsWith('.json')).map(async (n) => ({
    id: n.slice(0, -5),
    mtime: (await fsp.stat(path.join(incomingDir(), n)).catch(() => null))?.mtimeMs ?? 0,
  })));
  entries.sort((a, b) => b.mtime - a.mtime);
  for (const [i, e] of entries.entries()) {
    if (i >= MAX_STAGED - 1 || Date.now() - e.mtime > STAGED_TTL_MS) await discardStaged(e.id);
  }
}

/** Streams the request body (the raw image) into the waiting room and checks what it is. */
export async function receiveUpload(req: Request, userId: number, fileName: string) {
  const max = maxUploadBytes();
  const maxLabel = `${+(max / 1048576).toFixed(1)} MB`;
  const declared = Number(req.get('content-length') || 0);
  if (declared > max) throw new AdError(`The image is larger than the ${maxLabel} limit (ADS_MAX_UPLOAD_MB)`, 413);

  await fsp.mkdir(incomingDir(), { recursive: true });
  await makeRoom();

  const chunks: Buffer[] = [];
  let size = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _enc, done) {
      size += chunk.length;
      if (size > max) return done(new AdError(`The image is larger than the ${maxLabel} limit (ADS_MAX_UPLOAD_MB)`, 413));
      chunks.push(chunk);
      done();
    },
  });
  try {
    await pipeline(req, meter);
  } catch (err) {
    if (err instanceof AdError) throw err;
    throw new AdError('The upload was interrupted — please try again', 400);
  }
  if (size === 0) throw new AdError('The upload was empty');
  if (declared && size !== declared) throw new AdError('The upload was incomplete — please try again', 400);

  const bytes = Buffer.concat(chunks);
  const info = readImageInfo(bytes);
  if (!info) throw new AdError('This is not a PNG, JPEG, GIF or WebP image (SVG and other formats are not accepted)', 415);

  const id = crypto.randomBytes(16).toString('hex');
  await fsp.writeFile(stagedFile(id), bytes, { flag: 'wx' });
  const staged: Staged = {
    ...info, id, size, sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    fileName: path.basename(fileName).slice(0, 200), uploadedBy: userId, createdAt: Date.now(),
  };
  await fsp.writeFile(stagedMeta(id), JSON.stringify(staged));
  return {
    upload_id: id,
    file_name: staged.fileName,
    mime_type: info.mime,
    file_size: size,
    width: info.width,
    height: info.height,
    /** Which formats this image can be used for. */
    fits: (Object.keys(FORMATS) as Format[]).filter((f) => fitProblem(f, info.width, info.height) === null),
    expires_at: new Date(staged.createdAt + STAGED_TTL_MS).toISOString(),
  };
}

/** null when an image of this size can be shown in this format; otherwise why not. */
export function fitProblem(format: Format, width: number, height: number): string | null {
  const f = FORMATS[format];
  const want = f.width / f.height;
  const got = width / height;
  if (Math.abs(got - want) / want > 0.03) {
    return `${f.label} ads must be ${f.width}×${f.height} (or larger in the same shape, e.g. ${f.width * 2}×${f.height * 2}); this image is ${width}×${height}`;
  }
  if (width < f.width || height < f.height) {
    return `${f.label} ads need at least ${f.width}×${f.height} pixels; this image is ${width}×${height}`;
  }
  return null;
}

/** Moves a staged upload into storage under its hash; returns the columns to save. */
async function adopt(s: Staged) {
  const name = `${s.sha256}.${s.ext}`;
  const target = path.join(storageDir(), name);
  if (await fsp.access(target).then(() => true, () => false)) await discardStaged(s.id);
  else {
    await fsp.rename(stagedFile(s.id), target);
    await removeQuietly(stagedMeta(s.id));
  }
  return { media_path: name, media_type: 'image' as const, mime_type: s.mime, file_size: s.size, sha256: s.sha256, width: s.width, height: s.height };
}

/** Deletes a banner file once no ad row uses it any more. */
async function releaseFile(mediaPath: string): Promise<void> {
  const still = await one<{ n: number }>('SELECT COUNT(*) AS n FROM ads WHERE media_path = ?', [mediaPath]);
  if (Number(still?.n ?? 0) > 0) return;
  try { await removeQuietly(mediaPathOf({ media_path: mediaPath })); } catch { /* outside the folder — never touch it */ }
}

// ── Campaigns (admin) ───────────────────────────────────────────────────────

export interface AdInput {
  title?: unknown; advertiser?: unknown; description?: unknown; click_url?: unknown;
  placements?: unknown; platform?: unknown; priority?: unknown;
  starts_at?: unknown; ends_at?: unknown; active?: unknown; upload_id?: unknown;
}

function text(raw: unknown, label: string, max: number, required: boolean): string | null {
  const s = String(raw ?? '').trim();
  if (!s) {
    if (required) throw new AdError(`${label} is required`);
    return null;
  }
  if (s.length > max) throw new AdError(`${label} is limited to ${max} characters`);
  return s;
}

function date(raw: unknown, label: string): Date | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 2100) throw new AdError(`${label} is not a valid date`);
  return d;
}

function bool(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0;
  return /^(1|true|yes|on)$/i.test(String(raw ?? '').trim());
}

function placementList(raw: unknown): Placement[] {
  const list = Array.isArray(raw) ? raw : String(raw ?? '').split(',');
  const ids = [...new Set(list.map((p) => String(p).trim()).filter(Boolean))];
  if (!ids.length) throw new AdError('Choose at least one placement');
  const unknown = ids.filter((p) => !isPlacement(p));
  if (unknown.length) throw new AdError(`Unknown placement: ${unknown.join(', ')}`);
  const formats = new Set((ids as Placement[]).map(formatOf));
  if (formats.size > 1) throw new AdError('All placements of one ad must use the same size — create a separate ad for each size');
  return ids as Placement[];
}

/**
 * Validates a create (all fields) or an update (only the fields sent) and
 * writes it. Returns the saved row.
 */
export async function save(existing: AdRow | null, body: AdInput, userId: number): Promise<{ ad: AdRow; fields: string[] }> {
  const creating = !existing;
  const cols: Record<string, unknown> = {};
  const has = (k: keyof AdInput) => creating || body[k] !== undefined;

  if (has('title')) cols.title = text(body.title, 'Title', 100, true);
  if (has('advertiser')) cols.advertiser = text(body.advertiser, 'Advertiser', 100, true);
  if (has('description')) cols.description = text(body.description, 'Description', 1000, false);
  if (has('click_url')) {
    const url = safeClickUrl(body.click_url);
    if (!url) throw new AdError('Destination URL must be a full http:// or https:// address, e.g. https://example.com/offer');
    cols.click_url = url;
  }
  if (has('platform')) {
    const p = String(body.platform ?? 'both');
    if (!['web', 'app', 'both'].includes(p)) throw new AdError('Device must be web, app or both');
    cols.platform = p;
  }
  if (has('priority')) cols.priority = parsePriority(body.priority);
  if (has('active')) cols.active = body.active === undefined ? 1 : bool(body.active) ? 1 : 0;

  const starts = has('starts_at') ? date(body.starts_at, 'Start date') : existing!.starts_at;
  if (creating && !starts) throw new AdError('Start date is required');
  const ends = body.ends_at !== undefined || creating ? date(body.ends_at, 'End date') : existing!.ends_at;
  if (starts && ends && ends.getTime() <= starts.getTime()) throw new AdError('The end date must be after the start date');
  if (has('starts_at')) cols.starts_at = starts;
  if (body.ends_at !== undefined || creating) cols.ends_at = ends;

  const placements = has('placements') ? placementList(body.placements) : placementsOf(existing!);
  if (has('placements')) cols.placements = placements.join(',');

  // The image must fit the size of the placements — the new one, or the one already saved.
  let staged: Staged | null = null;
  if (body.upload_id !== undefined && body.upload_id !== null && body.upload_id !== '') {
    staged = await readStaged(body.upload_id);
    if (!staged) throw new AdError('The uploaded image has expired — upload it again');
  } else if (creating) {
    throw new AdError('Upload a banner image');
  }
  const width = staged?.width ?? existing?.width ?? 0;
  const height = staged?.height ?? existing?.height ?? 0;
  if (placements.length) {
    const problem = fitProblem(formatOf(placements[0]), width, height);
    if (problem) throw new AdError(problem);
  }

  const previousFile = existing?.media_path ?? null;
  if (staged) Object.assign(cols, await adopt(staged));

  const keys = Object.keys(cols);
  let id = existing?.id ?? 0;
  if (creating) {
    cols.created_by = userId;
    const all = Object.keys(cols);
    const res = await exec(`INSERT INTO ads (${all.join(', ')}) VALUES (${all.map(() => '?').join(', ')})`, all.map((k) => cols[k]));
    id = Number(res.insertId);
  } else if (keys.length) {
    await exec(`UPDATE ads SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => cols[k]), id]);
  }
  if (staged && previousFile && previousFile !== cols.media_path) await releaseFile(previousFile);
  changed();
  return { ad: (await findAd(id))!, fields: keys };
}

export async function setActive(ad: AdRow, active: boolean): Promise<void> {
  await exec('UPDATE ads SET active = ? WHERE id = ?', [active ? 1 : 0, ad.id]);
  changed();
}

export async function remove(ad: AdRow): Promise<void> {
  await exec('DELETE FROM ads WHERE id = ?', [ad.id]);   // ad_stats rows go with it (ON DELETE CASCADE)
  await releaseFile(ad.media_path);
  changed();
}

export type AdStatus = 'running' | 'scheduled' | 'expired' | 'inactive';

const STATUS_SQL = `CASE WHEN a.active = 0 THEN 'inactive'
  WHEN a.starts_at > UTC_TIMESTAMP() THEN 'scheduled'
  WHEN a.ends_at IS NOT NULL AND a.ends_at <= UTC_TIMESTAMP() THEN 'expired'
  ELSE 'running' END`;

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

export function adminAdJson(ad: AdRow & { status?: AdStatus; impressions?: number; clicks?: number }, fileOk: boolean) {
  const placements = placementsOf(ad);
  const format = placements.length ? formatOf(placements[0]) : null;
  const impressions = Number(ad.impressions ?? 0);
  const clicks = Number(ad.clicks ?? 0);
  const issues: string[] = [];
  if (!fileOk) issues.push('The banner file is missing on the server — upload it again');
  if (!safeClickUrl(ad.click_url)) issues.push('The destination URL is not valid');
  if (ad.media_type !== 'image') issues.push('Video ads are no longer delivered — replace it with an image');
  if (format && fitProblem(format, ad.width ?? 0, ad.height ?? 0)) issues.push('The image does not fit its placement size');
  return {
    id: ad.id,
    title: ad.title,
    advertiser: ad.advertiser,
    description: ad.description,
    click_url: ad.click_url,
    placements,
    format,
    platform: ad.platform,
    priority: priorityName(ad.priority),
    starts_at: iso(ad.starts_at),
    ends_at: iso(ad.ends_at),
    active: !!ad.active,
    status: ad.status ?? null,
    media_url: `/api/admin/ads/${ad.id}/media?v=${ad.sha256.slice(0, 12)}`,
    mime_type: ad.mime_type,
    file_size: Number(ad.file_size),
    width: ad.width,
    height: ad.height,
    impressions,
    clicks,
    ctr: impressions ? clicks / impressions : 0,
    issues,
    created_at: iso(ad.created_at),
    updated_at: iso(ad.updated_at),
  };
}

export interface ListFilter { q?: unknown; status?: unknown; placement?: unknown; platform?: unknown }

export async function list(filter: ListFilter) {
  const where: string[] = [];
  const params: unknown[] = [];
  const q = String(filter.q ?? '').trim().slice(0, 100);
  if (q) {
    where.push('(a.title LIKE ? OR a.advertiser LIKE ? OR a.description LIKE ?)');
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    params.push(like, like, like);
  }
  if (isPlacement(filter.placement)) { where.push('FIND_IN_SET(?, a.placements) > 0'); params.push(filter.placement); }
  if (filter.platform === 'web' || filter.platform === 'app') { where.push("a.platform IN (?, 'both')"); params.push(filter.platform); }
  if (filter.platform === 'both') where.push("a.platform = 'both'");
  const status = String(filter.status ?? '');
  const statusFilter = ['running', 'scheduled', 'expired', 'inactive'].includes(status) ? status : null;

  const rows = await query<AdRow & { status: AdStatus; impressions: number; clicks: number }>(
    `SELECT * FROM (
       SELECT a.*, ${STATUS_SQL} AS status, COALESCE(s.impressions, 0) AS impressions, COALESCE(s.clicks, 0) AS clicks
       FROM ads a
       LEFT JOIN (SELECT ad_id, SUM(impressions) AS impressions, SUM(clicks) AS clicks FROM ad_stats GROUP BY ad_id) s ON s.ad_id = a.id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ) t
     ${statusFilter ? 'WHERE t.status = ?' : ''}
     ORDER BY FIELD(t.status, 'running', 'scheduled', 'inactive', 'expired'), t.priority DESC, t.updated_at DESC
     LIMIT 500`,
    statusFilter ? [...params, statusFilter] : params,
  );
  const counts = await query<{ status: AdStatus; n: number }>(`SELECT ${STATUS_SQL} AS status, COUNT(*) AS n FROM ads a GROUP BY status`);
  return {
    ads: await Promise.all(rows.map(async (r) => adminAdJson(normalise(r) as typeof r, await fileExists(r)))),
    counts: Object.fromEntries(['running', 'scheduled', 'expired', 'inactive'].map((s) => [s, Number(counts.find((c) => c.status === s)?.n ?? 0)])),
  };
}

export async function detail(ad: AdRow) {
  const row = await one<AdRow & { status: AdStatus; impressions: number; clicks: number }>(
    `SELECT a.*, ${STATUS_SQL} AS status,
       (SELECT COALESCE(SUM(impressions), 0) FROM ad_stats WHERE ad_id = a.id) AS impressions,
       (SELECT COALESCE(SUM(clicks), 0) FROM ad_stats WHERE ad_id = a.id) AS clicks
     FROM ads a WHERE a.id = ?`, [ad.id]);
  return adminAdJson(normalise(row ?? ad) as typeof row & AdRow, await fileExists(ad));
}

// ── Analytics (admin) ───────────────────────────────────────────────────────

const ctr = (impressions: number, clicks: number) => (impressions ? clicks / impressions : 0);
const num = (v: unknown) => Number(v ?? 0);
const dayOf = (d: unknown) => (typeof d === 'string' ? d.slice(0, 10) : new Date(d as Date).toISOString().slice(0, 10));
const placementLabel = (p: string) => (isPlacement(p) ? PLACEMENTS[p].label : 'Not recorded (older counts)');

/**
 * Where a window's ad counts are read from: the 5-minute counts when they
 * cover it, the daily counts for a day-by-day window that starts earlier.
 * `where` filters the table; `bar` is the SQL for a row's bar index (null:
 * use the day column and the range's day list).
 */
interface AdSource { table: 'ad_stat_buckets' | 'ad_stats'; where: string; params: unknown[]; bar: { sql: string; params: number[] } | null; resolution: Resolution }

function sourceFor(r: TimeRange, since: number | null): AdSource {
  const resolution = resolutionFor(r, since);
  if (resolution === 'daily') {
    return { table: 'ad_stats', where: 's.day BETWEEN ? AND ?', params: [r.days[0], r.days[r.days.length - 1]], bar: null, resolution };
  }
  return {
    table: 'ad_stat_buckets', where: 's.bucket >= ? AND s.bucket < ?',
    params: [sqlTime(bucketOf(r.from)), sqlTime(r.to)], bar: barSql('s.bucket', r), resolution,
  };
}

/** One bar per step of the window, filled from rows that carry a bar index `i` (or a `day`). */
function fillBars(r: TimeRange, rows: Record<string, unknown>[]) {
  const bars = barStarts(r).map((t) => ({ t, impressions: 0, clicks: 0, ctr: 0 }));
  for (const row of rows) {
    const i = row.i !== undefined ? num(row.i) : r.days.indexOf(dayOf(row.day));
    const b = bars[i];
    if (!b) continue;
    b.impressions += num(row.impressions);
    b.clicks += num(row.clicks);
  }
  for (const b of bars) b.ctr = ctr(b.impressions, b.clicks);
  return bars;
}

const perBarSql = (src: AdSource) => (src.bar ? `${src.bar.sql} AS i` : 's.day');
const perBarGroup = (src: AdSource) => (src.bar ? 'i' : 's.day');
const perBarParams = (src: AdSource) => (src.bar ? src.bar.params : []);

/** Impressions, clicks and CTR in one window — all ads, or one. */
export async function report(r: TimeRange, adId: number | null) {
  await flushCounts();   // include what is still in memory
  const since = await stepsDetailSince();
  const src = sourceFor(r, since);
  const scope = adId ? ' AND s.ad_id = ?' : '';
  const params = adId ? [...src.params, adId] : src.params;
  const sum = 'SUM(s.impressions) AS impressions, SUM(s.clicks) AS clicks';

  const [perBar, byPlacement, byPlatform, byAd] = await Promise.all([
    query(`SELECT ${perBarSql(src)}, ${sum} FROM ${src.table} s WHERE ${src.where}${scope} GROUP BY ${perBarGroup(src)}`, [...perBarParams(src), ...params]),
    query<{ placement: string; impressions: number; clicks: number }>(
      `SELECT s.placement, ${sum} FROM ${src.table} s WHERE ${src.where}${scope} GROUP BY s.placement`, params),
    query<{ platform: string; impressions: number; clicks: number }>(
      `SELECT s.platform, ${sum} FROM ${src.table} s WHERE ${src.where}${scope} GROUP BY s.platform`, params),
    query<{ id: number; title: string; advertiser: string | null; status: AdStatus; impressions: number; clicks: number }>(
      `SELECT a.id, a.title, a.advertiser, ${STATUS_SQL} AS status, ${sum}
       FROM ${src.table} s JOIN ads a ON a.id = s.ad_id
       WHERE ${src.where}${scope} GROUP BY a.id ORDER BY impressions DESC LIMIT 100`, params),
  ]);

  const row = <T extends { impressions: number; clicks: number }>(x: T) => {
    const i = num(x.impressions);
    const c = num(x.clicks);
    return { ...x, impressions: i, clicks: c, ctr: ctr(i, c) };
  };
  const series = fillBars(r, perBar);
  const totals = series.reduce((t, b) => ({ impressions: t.impressions + b.impressions, clicks: t.clicks + b.clicks }), { impressions: 0, clicks: 0 });

  return {
    range: describeRange(r),
    resolution: src.resolution,
    detail_since: since !== null ? new Date(since).toISOString() : null,
    totals: { ...totals, ctr: ctr(totals.impressions, totals.clicks) },
    series,
    by_placement: byPlacement.map((x) => ({ ...row(x), label: placementLabel(x.placement) })).sort((a, b) => b.impressions - a.impressions),
    by_platform: byPlatform.map(row),
    by_ad: byAd.map((x) => row({ ...x, id: num(x.id) })),
  };
}

// ── One ad's tracking (Admin → Ads → an ad) ─────────────────────────────────

const DAY_MS = 86_400_000;

/**
 * The window "All time" stands for: from the ad's first impression (or its
 * creation, whichever is earlier), at most two years back, until now.
 */
async function allTimeRange(ad: AdRow, firstDay: string | null): Promise<TimeRange> {
  const now = Date.now();
  const created = new Date(ad.created_at).getTime();
  const first = firstDay ? Date.parse(`${firstDay}T00:00:00Z`) - DAY_MS : created;   // a day early: the day is in the reset timezone
  const from = Math.max(Math.min(first, created), now - 730 * DAY_MS);
  return makeRange('all', Math.min(from, now - 3_600_000), now);
}

/**
 * Everything tracked for a single ad in one window (or its whole life): a
 * bar per step, the same length of time just before it for comparison,
 * lifetime totals, when it was first and last seen, its best bar, and where
 * and on which device it was seen — placement by device.
 */
export async function adTracking(ad: AdRow, window: TimeRange | 'all') {
  await flushCounts();   // include what is still in memory
  const id = ad.id;
  const sum = 'COALESCE(SUM(s.impressions), 0) AS impressions, COALESCE(SUM(s.clicks), 0) AS clicks';

  const life = await one<{ impressions: number; clicks: number; first_day: string | null; last_day: string | null; active_days: number }>(
    `SELECT COALESCE(SUM(impressions), 0) AS impressions, COALESCE(SUM(clicks), 0) AS clicks,
            MIN(CASE WHEN impressions > 0 THEN day END) AS first_day, MAX(CASE WHEN impressions > 0 THEN day END) AS last_day,
            COUNT(DISTINCT CASE WHEN impressions > 0 THEN day END) AS active_days
     FROM ad_stats WHERE ad_id = ?`, [id]);
  const firstDay = life?.first_day ? dayOf(life.first_day) : null;
  const lastDay = life?.last_day ? dayOf(life.last_day) : null;

  const r = window === 'all' ? await allTimeRange(ad, firstDay) : window;
  const since = await stepsDetailSince();
  const src = sourceFor(r, since);
  const prevRange = previousRange(r);
  const prevSrc = sourceFor(prevRange, since);
  const one_ = ` AND s.ad_id = ?`;

  const [perBar, prev, matrix] = await Promise.all([
    query(`SELECT ${perBarSql(src)}, ${sum} FROM ${src.table} s WHERE ${src.where}${one_} GROUP BY ${perBarGroup(src)}`, [...perBarParams(src), ...src.params, id]),
    // A previous window the detailed counts only partly cover cannot be compared fairly.
    prevSrc.resolution === 'partial' ? Promise.resolve(null)
      : one<{ impressions: number; clicks: number }>(`SELECT ${sum} FROM ${prevSrc.table} s WHERE ${prevSrc.where}${one_}`, [...prevSrc.params, id]),
    query<{ placement: string; platform: string; impressions: number; clicks: number }>(
      `SELECT s.placement, s.platform, ${sum} FROM ${src.table} s WHERE ${src.where}${one_} GROUP BY s.placement, s.platform`, [...src.params, id]),
  ]);

  const stat = (i: number, c: number) => ({ impressions: i, clicks: c, ctr: ctr(i, c) });
  const series = fillBars(r, perBar);
  const totals = series.reduce((t, d) => ({ i: t.i + d.impressions, c: t.c + d.clicks }), { i: 0, c: 0 });
  const best = series.reduce<typeof series[number] | null>((b, d) => (d.impressions > (b?.impressions ?? 0) ? d : b), null);

  const placements = new Map<string, { placement: string; label: string; web: { i: number; c: number }; app: { i: number; c: number } }>();
  for (const x of matrix) {
    const p = placements.get(x.placement) ?? { placement: x.placement, label: placementLabel(x.placement), web: { i: 0, c: 0 }, app: { i: 0, c: 0 } };
    const cell = x.platform === 'app' ? p.app : p.web;
    cell.i += num(x.impressions); cell.c += num(x.clicks);
    placements.set(x.placement, p);
  }
  const platformTotal = (k: 'web' | 'app') => [...placements.values()].reduce((t, p) => ({ i: t.i + p[k].i, c: t.c + p[k].c }), { i: 0, c: 0 });
  const web = platformTotal('web');
  const app = platformTotal('app');

  return {
    ad: await detail(ad),
    range: { ...describeRange(r), bars: r.bars },
    resolution: src.resolution,
    detail_since: since !== null ? new Date(since).toISOString() : null,
    totals: { ...stat(totals.i, totals.c), per_bar: totals.i / r.bars },
    previous: prev ? { ...describeRange(prevRange), ...stat(num(prev.impressions), num(prev.clicks)) } : null,
    lifetime: {
      ...stat(num(life?.impressions), num(life?.clicks)),
      first_day: firstDay, last_day: lastDay, active_days: num(life?.active_days),
    },
    best: best && best.impressions > 0 ? best : null,
    series,
    by_platform: [{ platform: 'web', ...stat(web.i, web.c) }, { platform: 'app', ...stat(app.i, app.c) }],
    by_placement: [...placements.values()]
      .map((p) => ({ placement: p.placement, label: p.label, ...stat(p.web.i + p.app.i, p.web.c + p.app.c), web: stat(p.web.i, p.web.c), app: stat(p.app.i, p.app.c) }))
      .sort((a, b) => b.impressions - a.impressions),
  };
}

/** The same tracking as CSV — one row per bar, placement and device. */
export async function adTrackingCsv(ad: AdRow, window: TimeRange | 'all'): Promise<string> {
  await flushCounts();
  const life = await one<{ first_day: string | null }>('SELECT MIN(CASE WHEN impressions > 0 THEN day END) AS first_day FROM ad_stats WHERE ad_id = ?', [ad.id]);
  const r = window === 'all' ? await allTimeRange(ad, life?.first_day ? dayOf(life.first_day) : null) : window;
  const src = sourceFor(r, await stepsDetailSince());
  const rows = await query(
    `SELECT ${perBarSql(src)}, s.placement, s.platform, SUM(s.impressions) AS impressions, SUM(s.clicks) AS clicks
     FROM ${src.table} s WHERE ${src.where} AND s.ad_id = ?
     GROUP BY ${perBarGroup(src)}, s.placement, s.platform ORDER BY ${perBarGroup(src)}, s.placement, s.platform`,
    [...perBarParams(src), ...src.params, ad.id]);
  const starts = barStarts(r);
  const cell = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [['period_start_utc', 'step', 'placement', 'device', 'impressions', 'clicks', 'ctr_percent'].join(',')];
  for (const x of rows) {
    const start = x.i !== undefined ? starts[num(x.i)] : dayOf(x.day);
    if (!start) continue;
    const i = num(x.impressions); const c = num(x.clicks);
    lines.push([start, src.resolution === 'daily' ? '1d' : r.step, String(x.placement || 'not recorded'), String(x.platform), i, c, (ctr(i, c) * 100).toFixed(2)].map(cell).join(','));
  }
  return lines.join('\n') + '\n';
}
