import { api } from './client.js';

/**
 * Encrypt a secret in the browser before it is sent, with the server's RSA
 * public key (RSA-OAEP, SHA-256). The request body — what the Network tab, a
 * proxy or a browser extension can read — then carries only ciphertext; the
 * private key never leaves the server.
 *
 * WebCrypto only exists in a secure context: https:// or localhost. Opened
 * over plain http on a LAN address, sealing is refused rather than falling
 * back to sending the key in the clear.
 */

let publicKey: Promise<CryptoKey> | null = null;

function loadKey(): Promise<CryptoKey> {
  publicKey ??= api.get<{ spki: string }>('/admin/settings/transport-key').then(({ spki }) => {
    const der = Uint8Array.from(atob(spki), (c) => c.charCodeAt(0));
    return crypto.subtle.importKey('spki', der, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  });
  // A failed fetch must not be cached forever.
  publicKey.catch(() => { publicKey = null; });
  return publicKey;
}

/** The server regenerates its key pair on restart; call this to fetch the new one. */
export const forgetServerKey = () => { publicKey = null; };

function requireSecureContext() {
  if (!window.isSecureContext || !crypto?.subtle) {
    throw new Error('Open the admin console over a secure (https) connection to handle API keys — this connection cannot encrypt them.');
  }
}

const toB64 = (buf: ArrayBuffer) => {
  let binary = '';
  for (const byte of new Uint8Array(buf)) binary += String.fromCharCode(byte);
  return btoa(binary);
};

/**
 * Receive a secret from the server without it appearing in the response:
 * make a one-time key pair (private half non-extractable, memory only), hand
 * the server the public half, and decrypt what comes back.
 */
export async function receiveSealed(request: (spki: string) => Promise<{ sealed: string }>): Promise<string> {
  requireSecureContext();
  const pair = await crypto.subtle.generateKey(
    { name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    false,
    ['encrypt', 'decrypt'],
  );
  const spki = toB64(await crypto.subtle.exportKey('spki', pair.publicKey));
  const { sealed } = await request(spki);
  const cipher = Uint8Array.from(atob(sealed), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, pair.privateKey, cipher));
}

export async function seal(plain: string): Promise<string> {
  requireSecureContext();
  const key = await loadKey();
  return toB64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, key, new TextEncoder().encode(plain)));
}
