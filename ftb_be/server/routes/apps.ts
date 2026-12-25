import { Router, type NextFunction, type Request, type Response } from 'express';
import { audit } from '../db/events.js';
import { exec } from '../db/pool.js';
import { trustedIp } from '../auth.js';
import { createLimiter } from '../rateLimit.js';
import * as releases from '../releases/releases.js';
import { ReleaseError } from '../releases/releases.js';

/**
 * Android app releases over HTTP.
 *
 *   public  GET  /api/app-version?app=goalstream        what the installed app asks on every launch
 *           GET  /api/apps                              each app + its live build (the website's "Get the app")
 *           GET  /api/apps/:app/download                the live APK — a stable link for the website
 *           GET  /api/downloads/:app/:version/:file     a specific build, only while it is live
 *
 *   admin   GET    /api/admin/apps                                apps with their live build
 *   (all    GET    /api/admin/apps/:app                           one app + its full build history
 *   under   PATCH  /api/admin/apps/:app                           name / description / package name
 *   /api/   POST   /api/admin/apps/:app/uploads?name=x.apk        raw APK body → checked, waiting to publish
 *   admin)  DELETE /api/admin/apps/:app/uploads/:id               discard an upload
 *           POST   /api/admin/apps/:app/versions                  publish an upload
 *           PATCH  /api/admin/apps/:app/versions/:id              notes / minimum / force / activate / deactivate
 *           DELETE /api/admin/apps/:app/versions/:id              delete an inactive build
 *           GET    /api/admin/apps/:app/versions/:id/download     any build, live or not
 */

const route = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch((err) => {
      if (err instanceof ReleaseError) {
        if (!res.headersSent) res.status(err.status).json({ detail: err.message });
        return;
      }
      next(err);
    });
  };

// A phone installs an update once and a browser downloads once, so a burst
// of downloads from one address is a script or a loop. Generous by default:
// behind a mobile carrier's NAT many phones share one IP, and on release day
// they all update at once. Resumed chunks (Range) don't count.
// APP_DOWNLOADS_PER_15MIN in .env (default 120).
const downloadsPer15Min = Math.max(1, Number(process.env.APP_DOWNLOADS_PER_15MIN) || 120);
const downloadLimiter = createLimiter({ windowMs: 15 * 60 * 1000, max: downloadsPer15Min, message: 'Too many downloads from this address. Please try again in a few minutes.' });

// ── Public ──────────────────────────────────────────────────────────────────

export const appsPublicRouter = Router();

/**
 * The one call the installed app makes on launch. Returns the app's LIVE
 * build only. The shape is flat — a small, stable contract with the app's
 * update service (lib/core/update/app_updater.dart).
 */
appsPublicRouter.get('/app-version', route(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const app = await releases.findApp(req.query.app);
  if (!app) return res.status(404).json({ detail: 'Unknown app' });
  const live = await releases.activeVersion(app.slug);
  if (!live) return res.status(404).json({ code: 'NO_RELEASE', detail: 'No release is available for this app yet' });
  res.json({
    app: app.slug,
    package_name: app.package_name,
    version_name: live.version_name,
    version_code: live.version_code,
    minimum_version_code: live.minimum_version_code,
    force_update: !!live.force_update,
    release_notes: releases.notesList(live.release_notes),
    file_size: Number(live.file_size),
    sha256: live.sha256,
    signer_sha256: live.signer_sha256,
    min_sdk: live.min_sdk,
    published_at: live.created_at ? new Date(live.created_at).toISOString() : null,
    download_path: releases.downloadPathOf(live),
    download_url: `${releases.publicBaseUrl(req)}${releases.downloadPathOf(live)}`,
  });
}));

appsPublicRouter.get('/apps', route(async (_req, res) => {
  const out = [];
  for (const app of await releases.listApps()) {
    const live = await releases.activeVersion(app.slug);
    out.push({
      slug: app.slug,
      name: app.name,
      description: app.description,
      package_name: app.package_name,
      available: !!live,
      latest: live ? releases.publicVersionJson(live) : null,
      download_path: `/api/apps/${app.slug}/download`,
    });
  }
  res.json(out);
}));

/** The live build, whatever it is today — the website's download button. */
appsPublicRouter.get('/apps/:app/download', downloadLimiter, route(async (req, res) => {
  const app = await releases.findApp(req.params.app);
  const live = app ? await releases.activeVersion(app.slug) : null;
  if (!live) return res.status(404).json({ detail: 'This app has no release yet' });
  await releases.streamApk(req, res, live, { count: true });
}));

/**
 * The link the version check hands out. Only a LIVE build can be fetched this
 * way, so switching a release off in the console also stops every link to it.
 */
appsPublicRouter.get('/downloads/:app/:version/:file', downloadLimiter, route(async (req, res) => {
  const slug = releases.normaliseSlug(req.params.app);
  const live = slug ? await releases.activeVersionNamed(slug, String(req.params.version ?? '')) : null;
  if (!live || req.params.file !== releases.downloadNameOf(live)) return res.status(404).json({ detail: 'This release is no longer available' });
  await releases.streamApk(req, res, live, { count: true });
}));

// ── Admin (mounted inside adminRouter, so requireAdmin already ran) ─────────

export const appsAdminRouter = Router();

const log = (req: Request, action: string, target: { type: string; id: string | number }, details?: unknown) =>
  audit({ id: req.user!.id, username: req.user!.username }, action, target, details, trustedIp(req));

async function appOr404(req: Request, res: Response) {
  const app = await releases.findApp(req.params.app);
  if (!app) res.status(404).json({ detail: 'App not found' });
  return app;
}

async function adminAppJson(app: releases.AppRow) {
  const [live, summary] = await Promise.all([releases.activeVersion(app.slug), releases.appSummary(app.slug)]);
  return {
    slug: app.slug,
    name: app.name,
    description: app.description,
    package_name: app.package_name,
    available: !!live,
    active: live ? releases.adminVersionJson(live, await releases.fileExists(live)) : null,
    version_count: summary.versionCount,
    highest_version_code: summary.highestVersionCode,
    total_downloads: summary.totalDownloads,
    /** The key every new build must be signed with (null until the first release). */
    signer_sha256: summary.signer?.signer_sha256 ?? null,
    signer_subject: summary.signer?.signer_subject ?? null,
    max_upload_mb: Math.round(releases.maxUploadBytes() / 1048576),
    updated_at: app.updated_at ? new Date(app.updated_at).toISOString() : null,
  };
}

async function detailJson(app: releases.AppRow) {
  const versions = await releases.versionsOf(app.slug);
  return {
    app: await adminAppJson(app),
    versions: await Promise.all(versions.map(async (v) => releases.adminVersionJson(v, await releases.fileExists(v)))),
  };
}

appsAdminRouter.get('/', route(async (_req, res) => {
  res.json(await Promise.all((await releases.listApps()).map(adminAppJson)));
}));

appsAdminRouter.get('/:app', route(async (req, res) => {
  const app = await appOr404(req, res);
  if (app) res.json(await detailJson(app));
}));

appsAdminRouter.patch('/:app', route(async (req, res) => {
  const app = await appOr404(req, res);
  if (!app) return;
  const body = req.body ?? {};
  const changes: Record<string, string | null> = {};
  if (body.name !== undefined) {
    const name = String(body.name ?? '').trim();
    if (!name || name.length > 100) return res.status(422).json({ detail: 'Name must be 1–100 characters' });
    changes.name = name;
  }
  if (body.description !== undefined) {
    const d = String(body.description ?? '').trim();
    if (d.length > 500) return res.status(422).json({ detail: 'Description is limited to 500 characters' });
    changes.description = d || null;
  }
  if (body.package_name !== undefined) {
    const p = String(body.package_name ?? '').trim();
    if (p && !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(p)) return res.status(422).json({ detail: 'Package name looks like com.goalstream.app' });
    changes.package_name = p || null;
  }
  const keys = Object.keys(changes);
  if (!keys.length) return res.status(422).json({ detail: 'Nothing to change' });
  await exec(`UPDATE apps SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE slug = ?`, [...keys.map((k) => changes[k]), app.slug]);
  await log(req, 'app.update', { type: 'app', id: app.slug }, changes);
  res.json(await detailJson((await releases.findApp(app.slug))!));
}));

/** Body: the raw APK (Content-Type application/vnd.android.package-archive). */
appsAdminRouter.post('/:app/uploads', route(async (req, res) => {
  const app = await appOr404(req, res);
  if (!app) return;
  const type = String(req.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (type && !['application/vnd.android.package-archive', 'application/octet-stream'].includes(type)) {
    return res.status(415).json({ detail: 'Send the APK file itself as the request body' });
  }
  const review = await releases.receiveUpload(req, app, req.user!.id, String(req.query.name ?? 'app.apk'));
  res.status(201).json(review);
}));

appsAdminRouter.delete('/:app/uploads/:id', route(async (req, res) => {
  await releases.discardStaged(req.params.id);
  res.status(204).end();
}));

/** Body: { upload_id, release_notes?, minimum_version_code?, force_update?, activate?, override_signing_checks? } */
appsAdminRouter.post('/:app/versions', route(async (req, res) => {
  const app = await appOr404(req, res);
  if (!app) return;
  const body = req.body ?? {};
  const previous = await releases.activeVersion(app.slug);
  const { id, overridden } = await releases.publish(app, {
    uploadId: body.upload_id,
    releaseNotes: body.release_notes,
    minimumVersionCode: body.minimum_version_code,
    forceUpdate: body.force_update,
    activate: body.activate,
    overrideSigningChecks: body.override_signing_checks,
  }, req.user!.id);
  const v = (await releases.findVersion(app.slug, id))!;
  await log(req, 'app.version_published', { type: 'app', id: app.slug }, {
    version: v.version_name, build: v.version_code, size: Number(v.file_size), activated: !!v.is_active,
    minimum_version_code: v.minimum_version_code, force_update: !!v.force_update, signing_override: overridden,
    previous_live: previous ? `${previous.version_name} (${previous.version_code})` : null,
  });
  res.status(201).json({
    ...(await detailJson(app)),
    message: v.is_active
      ? `${app.name} ${v.version_name} is live — phones are offered it the next time they open the app`
      : `${app.name} ${v.version_name} is uploaded but not live — activate it when you are ready`,
  });
}));

/** Body: release_notes?, minimum_version_code?, force_update?, is_active? */
appsAdminRouter.patch('/:app/versions/:id', route(async (req, res) => {
  const app = await appOr404(req, res);
  if (!app) return;
  const v = await releases.findVersion(app.slug, req.params.id);
  if (!v) return res.status(404).json({ detail: 'Build not found' });
  const body = req.body ?? {};

  const previous = await releases.activeVersion(app.slug);
  const fields = await releases.updateMeta(v, body);
  let lifecycle: 'activated' | 'deactivated' | null = null;
  if (body.is_active !== undefined) {
    const want = releases.parseBool(body.is_active, !!v.is_active);
    if (want && !v.is_active) { await releases.activate(v); lifecycle = 'activated'; }
    if (!want && v.is_active) { await releases.deactivate(v); lifecycle = 'deactivated'; }
  }
  if (!fields.length && !lifecycle) return res.status(422).json({ detail: 'Nothing to change' });

  const rollback = lifecycle === 'activated' && previous && v.version_code < previous.version_code;
  await log(req, lifecycle ? `app.version_${rollback ? 'rolled_back' : lifecycle}` : 'app.version_updated', { type: 'app', id: app.slug }, {
    version: v.version_name, build: v.version_code, ...(fields.length ? { fields } : {}),
    ...(lifecycle === 'activated' && previous ? { previous_live: `${previous.version_name} (${previous.version_code})` } : {}),
  });
  res.json({
    ...(await detailJson(app)),
    message: lifecycle === 'activated'
      ? rollback ? `Rolled back — ${app.name} ${v.version_name} is live again` : `${app.name} ${v.version_name} is now live`
      : lifecycle === 'deactivated'
        ? `${v.version_name} is switched off — nothing is offered until you activate a build`
        : `${v.version_name} updated`,
  });
}));

appsAdminRouter.delete('/:app/versions/:id', route(async (req, res) => {
  const app = await appOr404(req, res);
  if (!app) return;
  const v = await releases.findVersion(app.slug, req.params.id);
  if (!v) return res.status(404).json({ detail: 'Build not found' });
  await releases.remove(v);
  await log(req, 'app.version_deleted', { type: 'app', id: app.slug }, { version: v.version_name, build: v.version_code });
  res.json({ ...(await detailJson(app)), message: `${v.version_name} and its APK were deleted` });
}));

/** Admins can download any build, live or not — e.g. to try one before activating it. */
appsAdminRouter.get('/:app/versions/:id/download', route(async (req, res) => {
  const app = await appOr404(req, res);
  if (!app) return;
  const v = await releases.findVersion(app.slug, req.params.id);
  if (!v) return res.status(404).json({ detail: 'Build not found' });
  await releases.streamApk(req, res, v, { count: false });
}));
