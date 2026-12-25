import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

/**
 * Two layers that keep API keys out of reach.
 *
 * At rest — AES-256-GCM. Secret settings are stored in MySQL only as
 * ciphertext, so a database dump yields no usable key. The master key
 * comes from SETTINGS_ENCRYPTION_KEY, or is generated once into
 * data/settings.key. Keep that file out of backups that travel with the
 * database; without it the stored keys cannot be read (by anyone, including
 * this server — they would have to be entered again).
 *
 * In transit — RSA-OAEP. The admin page encrypts a new key in the browser
 * with this server's public key before sending it, so the request body in the
 * browser's Network tab, a proxy log or an extension sees only ciphertext.
 * The key pair lives in memory and is regenerated on every start. This is on
 * top of HTTPS, not instead of it: in production serve the site over HTTPS.
 */

const PREFIX = 'enc:v1:';

/** Where the server keeps its generated secrets (DATA_DIR, default ./data). */
export const dataDir = () => path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));

function loadMasterKey(): Buffer {
  const configured = (process.env.SETTINGS_ENCRYPTION_KEY || '').trim();
  // Any string works; hashing it gives exactly the 32 bytes AES-256 needs.
  if (configured) return crypto.createHash('sha256').update(configured).digest();

  const file = path.join(dataDir(), 'settings.key');
  try {
    const key = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64');
    if (key.length === 32) return key;
  } catch { /* first run */ }
  const key = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, key.toString('base64'), { mode: 0o600 });
  return key;
}
const MASTER = loadMasterKey();

export const isEncrypted = (stored: string) => stored.startsWith(PREFIX);

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', MASTER, iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

/** Throws if the value was tampered with or encrypted under another master key. */
export function decrypt(stored: string): string {
  if (!isEncrypted(stored)) return stored;
  const raw = Buffer.from(stored.slice(PREFIX.length), 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', MASTER, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

/**
 * A stable, non-reversible id for a key, used to spot duplicates in the key
 * history without decrypting every row. Keyed with the master key, so it
 * cannot be checked against a guess by someone holding only the database.
 */
export const fingerprint = (plain: string) =>
  crypto.createHmac('sha256', MASTER).update(plain).digest('hex').slice(0, 32);

// ── Transport ───────────────────────────────────────────────────────────────

const transport = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });

/** The public half, as base64 SPKI — what WebCrypto's importKey('spki') takes. */
export const transportPublicKey = () =>
  transport.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

/**
 * The reverse direction: encrypt a secret for the browser, to a one-time
 * public key the page generated. Only that page's in-memory private key can
 * open it, so the response body shows ciphertext only. Rejects anything but
 * an RSA key of at least 2048 bits.
 */
export function sealForClient(plain: string, spkiB64: string): string {
  const key = crypto.createPublicKey({ key: Buffer.from(spkiB64, 'base64'), format: 'der', type: 'spki' });
  if (key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) {
    throw new Error('weak or unsupported key');
  }
  return crypto.publicEncrypt(
    { key, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    Buffer.from(plain, 'utf8'),
  ).toString('base64');
}

export function decryptTransport(b64: string): string {
  return crypto.privateDecrypt(
    { key: transport.privateKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    Buffer.from(b64, 'base64'),
  ).toString('utf8');
}
