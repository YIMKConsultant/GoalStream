/**
 * Encrypted settings file: .env.enc instead of a plain .env.
 *
 * The server's secrets (database password, API keys, JWT secret, …) are kept
 * on disk only as AES-256-GCM ciphertext. A copied file, a backup, a git
 * mistake or a non-root process reading the folder yields nothing usable.
 * GCM also detects tampering: a changed file is refused, never half-read.
 *
 * The 32-byte key is never stored next to the file. It comes from, in order:
 *   1. $CREDENTIALS_DIRECTORY/env_key   systemd LoadCredentialEncrypted= — the
 *      key file on disk is itself encrypted with this machine's own secret
 *      (and its TPM, when there is one), so it opens only on this server and
 *      only for this one service (deploy/goalstream-api.service)
 *   2. ENV_KEY_FILE                      a path to the key (local use)
 *   3. ENV_KEY                           the key itself (base64, local use)
 * After loading, ENV_KEY / ENV_KEY_FILE are removed from the environment so
 * child processes and /proc/<pid>/environ never show them.
 *
 * Limits, stated plainly: the running server must hold the decrypted values
 * in memory to use them. Someone who already has root on the live machine can
 * read that memory. Encryption protects copies; keeping attackers off root
 * (non-root service, firewall, no dev servers) protects the live server.
 *
 * Commands: npm run env:seal | env:open | env:check  (scripts/env.mjs)
 * Plain JavaScript so the backup scripts (plain node) can use it too.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

export const PLAIN_FILE = '.env';
export const SEALED_FILE = '.env.enc';
const MAGIC = 'GSENV1';

/** A key given as base64 of 32 bytes is used as is; any other text is hashed to 32 bytes. */
function toKey(text) {
  const t = String(text).trim();
  const raw = Buffer.from(t, 'base64');
  if (raw.length === 32 && raw.toString('base64').replace(/=+$/, '') === t.replace(/=+$/, '')) return raw;
  return crypto.createHash('sha256').update(t).digest();
}

/** The key and where it came from, or null when none is configured. */
export function findKey(env = process.env) {
  const credDir = env.CREDENTIALS_DIRECTORY;
  if (credDir && fs.existsSync(path.join(credDir, 'env_key'))) {
    return { key: toKey(fs.readFileSync(path.join(credDir, 'env_key'), 'utf8')), source: 'systemd credential' };
  }
  if (env.ENV_KEY_FILE) {
    if (!fs.existsSync(env.ENV_KEY_FILE)) throw new Error(`ENV_KEY_FILE not found: ${env.ENV_KEY_FILE}`);
    return { key: toKey(fs.readFileSync(env.ENV_KEY_FILE, 'utf8')), source: 'ENV_KEY_FILE' };
  }
  if (env.ENV_KEY) return { key: toKey(env.ENV_KEY), source: 'ENV_KEY' };
  return null;
}

export const newKeyText = () => crypto.randomBytes(32).toString('base64');

export function seal(plain, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(MAGIC));
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `${MAGIC}:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${ct.toString('base64')}\n`;
}

export function open(sealed, key) {
  const [magic, iv, tag, ct] = String(sealed).trim().split(':');
  if (magic !== MAGIC || !iv || !tag || ct === undefined) throw new Error(`${SEALED_FILE} is not a GoalStream encrypted settings file`);
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  d.setAAD(Buffer.from(MAGIC));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  try {
    return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
  } catch {
    throw new Error(`${SEALED_FILE} could not be decrypted: wrong key, or the file was changed`);
  }
}

/** Group/other can read it (Linux/macOS only; Windows has no such bits). */
export function tooOpen(file) {
  if (process.platform === 'win32' || !fs.existsSync(file)) return false;
  return (fs.statSync(file).mode & 0o077) !== 0;
}

/**
 * The settings of the folder `root`: .env.enc when present (it then needs a
 * key — no silent fallback to a plain file), otherwise .env.
 * Returns { values, source, warnings }; throws when .env.enc can't be opened.
 */
export function readSettings(root, env = process.env) {
  const sealedPath = path.join(root, SEALED_FILE);
  const plainPath = path.join(root, PLAIN_FILE);
  const warnings = [];
  for (const f of [sealedPath, plainPath]) {
    if (tooOpen(f)) warnings.push(`${f} can be read by other users — run: chmod 600 ${f}`);
  }
  if (fs.existsSync(sealedPath)) {
    const found = findKey(env);
    if (!found) {
      throw new Error(`${sealedPath} is encrypted but no key was given (systemd credential env_key, ENV_KEY_FILE or ENV_KEY). See deploy/SECURITY.md.`);
    }
    if (fs.existsSync(plainPath)) warnings.push(`${plainPath} still exists next to ${SEALED_FILE} and is IGNORED — delete it (it holds the secrets in plain text).`);
    const values = dotenv.parse(open(fs.readFileSync(sealedPath, 'utf8'), found.key));
    return { values, source: `${sealedPath} (encrypted, key from ${found.source})`, warnings };
  }
  if (fs.existsSync(plainPath)) {
    warnings.push(`${plainPath} is not encrypted — run: npm run env:seal`);
    return { values: dotenv.parse(fs.readFileSync(plainPath, 'utf8')), source: plainPath, warnings };
  }
  return { values: {}, source: null, warnings };
}

/** Puts `values` into process.env without overriding what is already set, then drops the key variables. */
export function apply(values, env = process.env) {
  for (const [k, v] of Object.entries(values)) if (env[k] === undefined) env[k] = v;
  delete env.ENV_KEY;
  delete env.ENV_KEY_FILE;
}
