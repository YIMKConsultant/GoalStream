import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { Transform } from 'stream';
import { pipeline } from 'stream/promises';
import type { Request, Response } from 'express';
import { exec, one, query, transaction } from '../db/pool.js';
import { dataDir } from '../secretBox.js';
import { looksLikeApk, readApkManifest, type ApkManifest } from './apkManifest.js';
import { readApkSigner, shortFingerprint, type ApkSigner } from './apkSignature.js';

/**
 * Android app releases: where the APKs live, how a build gets published, and
 * which build each app is serving.
 *
 * Storage. Every build is a file under APP_STORAGE_DIR (default data/apps):
 *
 *   data/apps/
 *     .incoming/                     uploads waiting for the admin to publish them
 *     goalstream/
 *       1.0.0/goalstream-1.0.0.apk
 *       1.1.0/goalstream-1.1.0.apk
 *
 * Nothing serves that folder statically. Downloads are streamed from the path
 * a version row names, so only published builds can ever be fetched. MySQL
 * (apps, app_versions) holds metadata only — never the binary.
 *
 * Publishing is two steps, so the admin sees exactly what will go live before
 * anything changes:
 *
 *   1. upload  — the APK is streamed to .incoming/, then read: package name,
 *                version, SDK levels, signing key. Every check that could make
 *                phones refuse the update is reported back ("review").
 *   2. publish — the same checks run again, the file is moved into its version
 *                folder and re-hashed, and the row is inserted. Activating it
 *                switches the previous build off in the same transaction.
 *
 * A failure at any point leaves the live release untouched. Old builds are
 * only deleted explicitly by the admin, and never while active.
 */

export class ReleaseError extends Error {
  constructor(message: string, public status = 422) {
    super(message);
  }
}

// ── Storage ─────────────────────────────────────────────────────────────────

export const storageDir = () => path.resolve(process.env.APP_STORAGE_DIR || path.join(dataDir(), 'apps'));
const incomingDir = () => path.join(storageDir(), '.incoming');

/** How big an upload may be (APP_MAX_UPLOAD_MB, default 300). */
export function maxUploadBytes(): number {
  const mb = Number(process.env.APP_MAX_UPLOAD_MB ?? 300);
  return (Number.isFinite(mb) && mb > 0 ? mb : 300) * 1024 * 1024;
}

/** Uploads that were never published are removed after this long. */
const STAGED_TTL_MS = 60 * 60 * 1000;
const MAX_STAGED = 8;

export async function initStorage(): Promise<void> {
  await fsp.mkdir(incomingDir(), { recursive: true });
  await sweepIncoming();
  setInterval(() => void sweepIncoming(), 15 * 60 * 1000).unref();
  console.log(`[Apps] APKs are stored in ${storageDir()}`);
}

async function sweepIncoming(): Promise<void> {
  try {
    const now = Date.now();
    for (const name of await fsp.readdir(incomingDir())) {
      const file = path.join(incomingDir(), name);
      const st = await fsp.stat(file).catch(() => null);
      if (st && now - st.mtimeMs > STAGED_TTL_MS) await removeQuietly(file);
    }
  } catch (err) {
    console.warn('[Apps] Could not clean the upload folder:', (err as Error).message);
  }
}

async function removeQuietly(file: string | null | undefined): Promise<void> {
  if (!file) return;
  try {
    await fsp.unlink(file);
  } catch (err: any) {
    if (err?.code !== 'ENOENT') console.warn(`[Apps] Could not remove ${file}:`, err?.message);
  }
}

/** Removes a version folder once its APK is gone. */
async function removeEmptyDir(dir: string): Promise<void> {
  try { await fsp.rmdir(dir); } catch { /* not empty, or already gone */ }
}

async function moveFile(from: string, to: string): Promise<void> {
  try {
    await fsp.rename(from, to);
  } catch (err: any) {
    if (err?.code !== 'EXDEV') throw err;
    await fsp.copyFile(from, to);
    await fsp.unlink(from);
  }
}

const sha256Of = (file: string) => new Promise<string>((resolve, reject) => {
  const hash = crypto.createHash('sha256');
  fs.createReadStream(file).on('data', (c) => hash.update(c)).on('error', reject).on('end', () => resolve(hash.digest('hex')));
});

/** Absolute path of a build's APK; a row can never point outside the storage folder. */
export function apkPathOf(v: Pick<VersionRow, 'apk_path'>): string {
  const root = storageDir();
  const resolved = path.resolve(root, v.apk_path);
  if (!resolved.startsWith(root + path.sep)) throw new ReleaseError('Stored APK path is outside the storage folder', 500);
  return resolved;
}

// ── Rows ────────────────────────────────────────────────────────────────────

export interface AppRow {
  slug: string;
  name: string;
  description: string | null;
  package_name: string | null;
  updated_at: Date;
}

export interface VersionRow {
  id: number;
  app_slug: string;
  version_name: string;
  version_code: number;
  apk_path: string;
  file_size: number;
  sha256: string;
  signer_sha256: string | null;
  signer_subject: string | null;
  debug_signed: number;
  min_sdk: number | null;
  target_sdk: number | null;
  release_notes: string | null;
  minimum_version_code: number;
  force_update: number;
  is_active: number;
  download_count: number;
  published_by: number | null;
  publisher: string | null;
  created_at: Date;
  updated_at: Date;
}

/** The app names phones and URLs use: plain identifiers only, so a slug can never carry a path. */
export function normaliseSlug(raw: unknown): string | null {
  const s = String(raw ?? '').trim().toLowerCase();
  return /^[a-z][a-z0-9_-]{0,39}$/.test(s) ? s : null;
}

export async function findApp(raw: unknown): Promise<AppRow | null> {
  const slug = normaliseSlug(raw);
  return slug ? one<AppRow>('SELECT * FROM apps WHERE slug = ?', [slug]) : null;
}

export const listApps = () => query<AppRow>('SELECT * FROM apps ORDER BY name');

const VERSION_SELECT = `
  SELECT v.*, u.username AS publisher
  FROM app_versions v LEFT JOIN users u ON u.id = v.published_by`;

export const activeVersion = (slug: string) =>
  one<VersionRow>(`${VERSION_SELECT} WHERE v.app_slug = ? AND v.is_active = 1`, [slug]);

export const versionsOf = (slug: string) =>
  query<VersionRow>(`${VERSION_SELECT} WHERE v.app_slug = ? ORDER BY v.version_code DESC`, [slug]);

export const findVersion = (slug: string, id: unknown) =>
  one<VersionRow>(`${VERSION_SELECT} WHERE v.app_slug = ? AND v.id = ?`, [slug, Number(id) || 0]);

/** The build phones are sent to by a /downloads link — only while it is active. */
export const activeVersionNamed = (slug: string, versionName: string) =>
  one<VersionRow>(`${VERSION_SELECT} WHERE v.app_slug = ? AND v.version_name = ? AND v.is_active = 1`, [slug, versionName]);

/** The newest build that recorded a signing key — the key every new build must match. */
const expectedSigner = (slug: string) =>
  one<Pick<VersionRow, 'signer_sha256' | 'signer_subject' | 'version_name'>>(
    'SELECT signer_sha256, signer_subject, version_name FROM app_versions WHERE app_slug = ? AND signer_sha256 IS NOT NULL ORDER BY version_code DESC LIMIT 1',
    [slug],
  );

export async function appSummary(slug: string) {
  const row = await one<{ n: number; highest: number | null; downloads: number | null }>(
    'SELECT COUNT(*) AS n, MAX(version_code) AS highest, SUM(download_count) AS downloads FROM app_versions WHERE app_slug = ?',
    [slug],
  );
  return {
    versionCount: Number(row?.n ?? 0),
    highestVersionCode: row?.highest == null ? null : Number(row.highest),
    totalDownloads: Number(row?.downloads ?? 0),
    signer: await expectedSigner(slug),
  };
}

// ── Parsing what the admin sends ────────────────────────────────────────────

/**
 * Version names double as folder names on disk, so the character set is
 * deliberately tight.
 */
export function parseVersionName(raw: unknown): string {
  const v = String(raw ?? '').trim();
  if (!v) throw new ReleaseError("The APK has no version name — set `version:` in pubspec.yaml and rebuild");
  if (v.length > 50 || !/^[0-9A-Za-z][0-9A-Za-z.+_-]*$/.test(v)) {
    throw new ReleaseError(`The APK's version name "${v.slice(0, 60)}" can't be used — use digits, letters and dots, e.g. 1.2.0`);
  }
  return v;
}

export function parseBool(raw: unknown, fallback: boolean): boolean {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'boolean') return raw;
  const s = String(raw).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(s)) return true;
  if (['0', 'false', 'no', 'off'].includes(s)) return false;
  throw new ReleaseError(`Expected yes or no, got "${String(raw).slice(0, 20)}"`);
}

/** 0 (nobody is forced) or a build code no higher than the release itself. */
export function parseMinimumCode(raw: unknown, versionCode: number): number {
  if (raw === undefined || raw === null || String(raw).trim() === '') return 0;
  const n = Number(String(raw).trim());
  if (!Number.isInteger(n) || n < 0) throw new ReleaseError('Minimum supported build must be 0 or a whole number');
  if (n > versionCode) throw new ReleaseError(`Minimum supported build (${n}) can't be higher than the release itself (${versionCode})`);
  return n;
}

export function parseNotes(raw: unknown): string | null {
  const text = String(raw ?? '').replace(/\r\n/g, '\n').trim();
  if (text.length > 5000) throw new ReleaseError('Release notes are limited to 5000 characters');
  return text || null;
}

/** One note per line; any bullet the admin typed ("- ", "• ", "* ") is dropped — the apps draw their own. */
export const notesList = (notes: string | null | undefined): string[] =>
  String(notes ?? '').split(/\r?\n/).map((l) => l.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);

// ── Checks ──────────────────────────────────────────────────────────────────

export interface Check {
  level: 'ok' | 'warning' | 'error';
  code: string;
  message: string;
  /** An error the admin may deliberately accept ("Override signing-key checks"). */
  overridable?: boolean;
}

/**
 * Everything that decides whether phones will accept this build as an update
 * of the app. Run when the APK is uploaded (shown to the admin) and again
 * when it is published (enforced).
 */
async function checksFor(app: AppRow, m: ApkManifest, signer: ApkSigner | null): Promise<Check[]> {
  const checks: Check[] = [];

  if (app.package_name && m.packageName && m.packageName !== app.package_name) {
    checks.push({ level: 'error', code: 'wrong_package', message: `This APK is ${m.packageName}, not ${app.name} (${app.package_name}). Choose the right file.` });
  } else if (m.packageName) {
    checks.push({ level: 'ok', code: 'package', message: `Package ${m.packageName}` });
  }

  let nameOk = true;
  try { parseVersionName(m.versionName); } catch (err) {
    nameOk = false;
    checks.push({ level: 'error', code: 'bad_version_name', message: (err as Error).message });
  }

  const code = m.versionCode ?? 0;
  if (!Number.isInteger(code) || code <= 0 || code > 2_100_000_000) {
    checks.push({ level: 'error', code: 'bad_version_code', message: 'The APK has no valid version code — rebuild it with `flutter build apk --release`.' });
  } else {
    const clash = await one<{ version_name: string; version_code: number }>(
      'SELECT version_name, version_code FROM app_versions WHERE app_slug = ? AND (version_code = ? OR version_name = ?) LIMIT 1',
      [app.slug, code, nameOk ? m.versionName : '\u0000'],
    );
    const { highestVersionCode: highest } = await appSummary(app.slug);
    if (clash) {
      checks.push({
        level: 'error', code: 'duplicate',
        message: clash.version_code === code
          ? `Build ${code} is already published as ${clash.version_name}. Raise \`version:\` in pubspec.yaml and rebuild.`
          : `Version ${m.versionName} is already published (build ${clash.version_code}). Raise \`version:\` in pubspec.yaml and rebuild.`,
      });
    } else if (highest !== null && code <= highest) {
      // Android refuses an update whose code is not higher than the installed one.
      checks.push({ level: 'error', code: 'not_higher', message: `Build ${code} is lower than the latest build (${highest}) — phones only install a higher build. Raise \`version:\` in pubspec.yaml and rebuild.` });
    } else {
      checks.push({
        level: 'ok', code: 'version',
        message: highest === null ? `Version ${m.versionName} (build ${code}) — the first release` : `Version ${m.versionName} (build ${code}) is newer than build ${highest} — phones will update to it`,
      });
    }
  }

  if (!signer) {
    checks.push({ level: 'error', code: 'unsigned', message: 'The APK is not signed (no v2/v3 signature), so Android refuses to install it. Build it with `flutter build apk --release`.' });
  } else {
    const expected = await expectedSigner(app.slug);
    if (expected?.signer_sha256 && expected.signer_sha256 !== signer.certSha256) {
      checks.push({
        level: 'error', code: 'key_changed', overridable: true,
        message: `Signed with a different key (${shortFingerprint(signer.certSha256)}${signer.subject ? `, ${signer.subject}` : ''}) than the published builds (${shortFingerprint(expected.signer_sha256)}, since ${expected.version_name}). Every phone would refuse it with "App not installed". Rebuild with the original key.`,
      });
    } else {
      checks.push({
        level: 'ok', code: 'key',
        message: expected ? `Signed with the same key as the published builds (${shortFingerprint(signer.certSha256)})` : `Signing key ${shortFingerprint(signer.certSha256)} — every future build must use this same key`,
      });
    }
    if (signer.isDebugKey) {
      checks.push({
        level: 'warning', code: 'debug_key',
        message: "Signed with this computer's Android debug key. Updates keep working only while every build comes from the same computer — set up a release key (ftb_app/README.md → Release signing) before you publish widely.",
      });
    }
  }
  return checks;
}

/** Throws the first blocking problem, unless it is one the admin chose to override. */
function enforce(checks: Check[], override: boolean) {
  const blocking = checks.find((c) => c.level === 'error' && !(c.overridable && override));
  if (blocking) throw new ReleaseError(blocking.message, blocking.code === 'duplicate' || blocking.code === 'not_higher' ? 409 : 422);
}

// ── Step 1: upload ──────────────────────────────────────────────────────────

interface Staged {
  id: string;
  app: string;
  fileName: string;
  size: number;
  sha256: string;
  manifest: ApkManifest;
  signer: ApkSigner | null;
  uploadedBy: number;
  createdAt: number;
}

const stagedFile = (id: string) => path.join(incomingDir(), `${id}.apk`);
const stagedMeta = (id: string) => path.join(incomingDir(), `${id}.json`);
const isStagedId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);

async function readStaged(id: unknown): Promise<Staged | null> {
  if (!isStagedId(id)) return null;
  try {
    return JSON.parse(await fsp.readFile(stagedMeta(id), 'utf8')) as Staged;
  } catch {
    return null;
  }
}

export async function discardStaged(id: unknown): Promise<void> {
  if (!isStagedId(id)) return;
  await removeQuietly(stagedFile(id));
  await removeQuietly(stagedMeta(id));
}

/** Keeps the waiting room small: only the newest few unpublished uploads stay. */
async function makeRoom(): Promise<void> {
  const entries = await Promise.all((await fsp.readdir(incomingDir()))
    .filter((n) => n.endsWith('.json'))
    .map(async (n) => ({ id: n.slice(0, -5), mtime: (await fsp.stat(path.join(incomingDir(), n)).catch(() => null))?.mtimeMs ?? 0 })));
  entries.sort((a, b) => b.mtime - a.mtime);
  for (const e of entries.slice(MAX_STAGED - 1)) await discardStaged(e.id);
}

/**
 * Streams the request body (the raw APK) into the waiting room, then reads
 * what is inside it. Never buffers the file in memory.
 */
export async function receiveUpload(req: Request, app: AppRow, userId: number, fileName: string) {
  const max = maxUploadBytes();
  const declared = Number(req.get('content-length') || 0);
  if (declared > max) throw new ReleaseError(`The APK is larger than the ${Math.round(max / 1048576)} MB limit (APP_MAX_UPLOAD_MB)`, 413);
  if (!/\.apk$/i.test(fileName)) throw new ReleaseError('Only .apk files can be published');

  await fsp.mkdir(incomingDir(), { recursive: true });
  try {
    const fsStat = await fsp.statfs(incomingDir());
    const free = Number(fsStat.bavail) * Number(fsStat.bsize);
    if (declared && free < declared * 2 + 50 * 1048576) throw new ReleaseError('The server is almost out of disk space — free some space and try again', 507);
  } catch (err) {
    if (err instanceof ReleaseError) throw err;
  }
  await makeRoom();

  const id = crypto.randomBytes(16).toString('hex');
  const part = `${stagedFile(id)}.part`;
  const hash = crypto.createHash('sha256');
  let size = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _enc, done) {
      size += chunk.length;
      if (size > max) return done(new ReleaseError(`The APK is larger than the ${Math.round(max / 1048576)} MB limit (APP_MAX_UPLOAD_MB)`, 413));
      hash.update(chunk);
      done(null, chunk);
    },
  });

  try {
    await pipeline(req, meter, fs.createWriteStream(part, { flags: 'wx' }));
  } catch (err) {
    await removeQuietly(part);
    if (err instanceof ReleaseError) throw err;
    throw new ReleaseError('The upload was interrupted — please try again', 400);
  }

  try {
    if (size === 0) throw new ReleaseError('The upload was empty');
    if (declared && size !== declared) throw new ReleaseError('The upload was incomplete — please try again', 400);
    const shape = await looksLikeApk(part);
    if (shape === 'not_zip') throw new ReleaseError('This file is not an APK (it is not a ZIP archive)');
    if (shape === 'no_manifest') throw new ReleaseError('This file is a ZIP but not an Android app (no AndroidManifest.xml)');
    const manifest = await readApkManifest(part);
    if (!manifest?.versionCode || !manifest.versionName) {
      throw new ReleaseError("The APK's AndroidManifest.xml could not be read, so its version is unknown. Build it with `flutter build apk --release`.");
    }
    const signer = await readApkSigner(part);
    await fsp.rename(part, stagedFile(id));
    const staged: Staged = {
      id, app: app.slug, fileName: path.basename(fileName).slice(0, 200), size, sha256: hash.digest('hex'),
      manifest, signer, uploadedBy: userId, createdAt: Date.now(),
    };
    await fsp.writeFile(stagedMeta(id), JSON.stringify(staged));
    return reviewJson(staged, await checksFor(app, manifest, signer));
  } catch (err) {
    await removeQuietly(part);
    await discardStaged(id);
    throw err;
  }
}

function reviewJson(s: Staged, checks: Check[]) {
  const errors = checks.filter((c) => c.level === 'error');
  return {
    upload_id: s.id,
    file_name: s.fileName,
    file_size: s.size,
    sha256: s.sha256,
    package_name: s.manifest.packageName,
    version_name: s.manifest.versionName,
    version_code: s.manifest.versionCode,
    min_sdk: s.manifest.minSdk,
    target_sdk: s.manifest.targetSdk,
    signer_sha256: s.signer?.certSha256 ?? null,
    signer_subject: s.signer?.subject ?? null,
    debug_signed: !!s.signer?.isDebugKey,
    checks,
    /** Publishable as it is. */
    publishable: errors.length === 0,
    /** Publishable only with "Override signing-key checks". */
    needs_override: errors.length > 0 && errors.every((c) => c.overridable),
    expires_at: new Date(s.createdAt + STAGED_TTL_MS).toISOString(),
  };
}

// ── Step 2: publish ─────────────────────────────────────────────────────────

export interface PublishInput {
  uploadId: unknown;
  releaseNotes?: unknown;
  minimumVersionCode?: unknown;
  forceUpdate?: unknown;
  activate?: unknown;
  overrideSigningChecks?: unknown;
}

/** Turns a reviewed upload into a published build. Returns the new version id. */
export async function publish(app: AppRow, input: PublishInput, userId: number): Promise<{ id: number; overridden: boolean }> {
  const staged = await readStaged(input.uploadId);
  if (!staged || staged.app !== app.slug) throw new ReleaseError('This upload has expired or was already published — upload the APK again', 410);
  const source = stagedFile(staged.id);
  const onDisk = await fsp.stat(source).catch(() => null);
  if (!onDisk || onDisk.size !== staged.size) throw new ReleaseError('This upload has expired — upload the APK again', 410);

  const override = parseBool(input.overrideSigningChecks, false);
  const checks = await checksFor(app, staged.manifest, staged.signer);
  enforce(checks, override);

  const versionName = parseVersionName(staged.manifest.versionName);
  const versionCode = staged.manifest.versionCode!;
  const minimum = parseMinimumCode(input.minimumVersionCode, versionCode);
  const force = parseBool(input.forceUpdate, false);
  const activate = parseBool(input.activate, true);
  const notes = parseNotes(input.releaseNotes);

  // Nothing may have changed the file since it was reviewed.
  if ((await sha256Of(source)) !== staged.sha256) {
    await discardStaged(staged.id);
    throw new ReleaseError('The uploaded file changed on the server since it was checked — upload it again', 409);
  }

  const relPath = path.posix.join(app.slug, versionName, `${app.slug}-${versionName}.apk`);
  const target = apkPathOf({ apk_path: relPath });
  let moved = false;
  try {
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await moveFile(source, target);
    moved = true;
    const stored = await fsp.stat(target);
    if (stored.size !== staged.size || (await sha256Of(target)) !== staged.sha256) {
      throw new ReleaseError('The APK did not store correctly — nothing was changed. Please try again', 500);
    }

    const id = await transaction(async (conn) => {
      if (activate) await conn.query('UPDATE app_versions SET is_active = 0 WHERE app_slug = ? AND is_active = 1', [app.slug]);
      const [res]: any = await conn.query(
        `INSERT INTO app_versions
           (app_slug, version_name, version_code, apk_path, file_size, sha256, signer_sha256, signer_subject, debug_signed,
            min_sdk, target_sdk, release_notes, minimum_version_code, force_update, is_active, published_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [app.slug, versionName, versionCode, relPath, stored.size, staged.sha256, staged.signer?.certSha256 ?? null,
          staged.signer?.subject ?? null, staged.signer?.isDebugKey ? 1 : 0, staged.manifest.minSdk, staged.manifest.targetSdk,
          notes, minimum, force ? 1 : 0, activate ? 1 : 0, userId],
      );
      return Number(res.insertId);
    });
    await removeQuietly(stagedMeta(staged.id));
    return { id, overridden: override && checks.some((c) => c.level === 'error') };
  } catch (err: any) {
    // The live release was only ever changed inside the transaction, which
    // has rolled back. The new file must not linger.
    if (moved) {
      await removeQuietly(target);
      await removeEmptyDir(path.dirname(target));
    }
    await discardStaged(staged.id);
    if (err?.code === 'ER_DUP_ENTRY') throw new ReleaseError(`Version ${versionName} (build ${versionCode}) was just published by someone else`, 409);
    throw err;
  }
}

// ── Lifecycle ───────────────────────────────────────────────────────────────

/** Makes this build the one phones are offered; every other build of the app goes inactive. */
export async function activate(v: VersionRow): Promise<void> {
  try {
    await fsp.access(apkPathOf(v), fs.constants.R_OK);
  } catch {
    throw new ReleaseError("This build's APK is missing on the server, so it can't be activated", 409);
  }
  await transaction(async (conn) => {
    await conn.query('UPDATE app_versions SET is_active = 0 WHERE app_slug = ? AND is_active = 1 AND id <> ?', [v.app_slug, v.id]);
    await conn.query('UPDATE app_versions SET is_active = 1 WHERE id = ?', [v.id]);
  });
}

/**
 * Switches a build off. Nothing is offered until another build is activated —
 * deliberately: promoting whatever is next-highest could bring back an even
 * older problem.
 */
export async function deactivate(v: VersionRow): Promise<void> {
  await exec('UPDATE app_versions SET is_active = 0 WHERE id = ?', [v.id]);
}

/** Notes, minimum supported build and force-update. The APK itself never changes. */
export async function updateMeta(v: VersionRow, body: { release_notes?: unknown; minimum_version_code?: unknown; force_update?: unknown }): Promise<string[]> {
  const sets: string[] = [];
  const params: unknown[] = [];
  if (body.release_notes !== undefined) { sets.push('release_notes = ?'); params.push(parseNotes(body.release_notes)); }
  if (body.minimum_version_code !== undefined) { sets.push('minimum_version_code = ?'); params.push(parseMinimumCode(body.minimum_version_code, v.version_code)); }
  if (body.force_update !== undefined) { sets.push('force_update = ?'); params.push(parseBool(body.force_update, !!v.force_update) ? 1 : 0); }
  if (sets.length) await exec(`UPDATE app_versions SET ${sets.join(', ')} WHERE id = ?`, [...params, v.id]);
  return sets.map((s) => s.split(' ')[0]);
}

/** Removes an inactive build: its row, its APK and its (now empty) folder. */
export async function remove(v: VersionRow): Promise<void> {
  if (v.is_active) throw new ReleaseError("The live build can't be deleted — activate another build first", 409);
  const file = apkPathOf(v);
  await exec('DELETE FROM app_versions WHERE id = ?', [v.id]);
  await removeQuietly(file);
  await removeEmptyDir(path.dirname(file));
}

// ── Downloads ───────────────────────────────────────────────────────────────

export const downloadNameOf = (v: Pick<VersionRow, 'app_slug' | 'version_name'>) => `${v.app_slug}-${v.version_name}.apk`;

/** Path phones download a build from (relative to the API). Works only while the build is active. */
export const downloadPathOf = (v: Pick<VersionRow, 'app_slug' | 'version_name'>) =>
  `/api/downloads/${v.app_slug}/${encodeURIComponent(v.version_name)}/${encodeURIComponent(downloadNameOf(v))}`;

/**
 * The server's own public address: PUBLIC_API_URL when set (behind a proxy
 * that rewrites the host), otherwise what the request came in on.
 */
export function publicBaseUrl(req: Request): string {
  const configured = String(process.env.PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const trustProxy = /^(1|true|yes)$/i.test(process.env.TRUST_PROXY || '');
  const forwarded = trustProxy ? String(req.get('x-forwarded-proto') ?? '').split(',')[0].trim() : '';
  return `${forwarded || req.protocol}://${req.get('host') ?? 'localhost'}`;
}

/**
 * Streams one build's APK. The path comes from the row, never from the
 * request. Range requests are honoured so downloads can resume.
 */
export async function streamApk(req: Request, res: Response, v: VersionRow, opts: { count: boolean }): Promise<void> {
  let file: string;
  let size: number;
  try {
    file = apkPathOf(v);
    size = (await fsp.stat(file)).size;
  } catch {
    console.error(`[Apps] APK missing on disk: ${v.app_slug} ${v.version_name} (${v.apk_path})`);
    res.status(503).json({ detail: 'The app file is temporarily unavailable' });
    return;
  }

  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', `attachment; filename="${downloadNameOf(v)}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('X-App-Version', v.version_name);
  res.setHeader('X-App-Version-Code', String(v.version_code));
  res.setHeader('X-Checksum-Sha256', v.sha256);

  const range = req.headers.range;
  if (!range) {
    // Counted once per full download, not per resumed chunk.
    if (opts.count && req.method === 'GET') {
      exec('UPDATE app_versions SET download_count = download_count + 1 WHERE id = ?', [v.id]).catch(() => null);
    }
    res.setHeader('Content-Length', size);
    if (req.method === 'HEAD') { res.end(); return; }
    await pipeline(fs.createReadStream(file), res).catch(() => null); // a closed tab is not an error
    return;
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(range);
  const start = m && m[1] ? Number(m[1]) : m && m[2] ? Math.max(0, size - Number(m[2])) : 0;
  const end = m && m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (!m || (!m[1] && !m[2]) || start > end || start >= size) {
    res.setHeader('Content-Range', `bytes */${size}`);
    res.status(416).end();
    return;
  }
  res.status(206);
  res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  res.setHeader('Content-Length', end - start + 1);
  if (req.method === 'HEAD') { res.end(); return; }
  await pipeline(fs.createReadStream(file, { start, end }), res).catch(() => null);
}

// ── JSON ────────────────────────────────────────────────────────────────────

const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

/** A build as the public site sees it — never the storage path. */
export function publicVersionJson(v: VersionRow) {
  return {
    version_name: v.version_name,
    version_code: v.version_code,
    file_size: Number(v.file_size),
    sha256: v.sha256,
    min_sdk: v.min_sdk,
    release_notes: notesList(v.release_notes),
    published_at: iso(v.created_at),
    download_path: downloadPathOf(v),
  };
}

export function adminVersionJson(v: VersionRow, fileOk: boolean) {
  return {
    id: v.id,
    version_name: v.version_name,
    version_code: v.version_code,
    file_size: Number(v.file_size),
    sha256: v.sha256,
    signer_sha256: v.signer_sha256,
    signer_subject: v.signer_subject,
    debug_signed: !!v.debug_signed,
    min_sdk: v.min_sdk,
    target_sdk: v.target_sdk,
    release_notes: v.release_notes ?? '',
    release_notes_list: notesList(v.release_notes),
    minimum_version_code: v.minimum_version_code,
    force_update: !!v.force_update,
    is_active: !!v.is_active,
    download_count: v.download_count,
    download_path: downloadPathOf(v),
    file_missing: !fileOk,
    published_by: v.publisher,
    published_at: iso(v.created_at),
    updated_at: iso(v.updated_at),
  };
}

export async function fileExists(v: VersionRow): Promise<boolean> {
  try {
    await fsp.access(apkPathOf(v), fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}
