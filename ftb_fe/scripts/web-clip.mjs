/**
 * The iPhone / iPad Home Screen profile: an Apple configuration profile
 * holding one Web Clip, which puts GoalStream on the Home Screen as a
 * full-screen web app.
 *
 * This is the only way a web page can start a Home Screen install on iOS —
 * there is no install API. The visitor taps "Install" on /app, Safari
 * downloads /goalstream.mobileconfig, and iOS finishes the install in
 * Settings → Profile Downloaded (the page shows those last taps). See
 * src/pages/GetApp.tsx.
 *
 * Served three ways, always with the content type iOS needs:
 *   npm run build      `node scripts/web-clip.mjs` writes dist/goalstream.mobileconfig
 *   npm run dev        made on request for the address the site is opened on (vite.config.ts)
 *   npm run preview    the dist/ file (vite.config.ts), or Caddy's file_server (deploy/site.caddy)
 *
 * Signing (recommended): unsigned profiles show "Not Verified" in red in
 * Settings. Set WEB_CLIP_CERT and WEB_CLIP_KEY to the site's TLS certificate
 * (full chain, PEM) and private key, and the profile is signed with openssl
 * so Settings shows "Verified" with the domain name. On the VPS those are
 * Caddy's own files, e.g.
 *
 *   /var/lib/caddy/.local/share/caddy/certificates/acme-v02.api.letsencrypt.org-directory/goalstream.pro/goalstream.pro.crt
 *   /var/lib/caddy/.local/share/caddy/certificates/acme-v02.api.letsencrypt.org-directory/goalstream.pro/goalstream.pro.key
 *
 * The certificate renews every ~60 days: re-sign by rebuilding (or, under
 * npm run dev, restarting). Installs made before then stay valid either way.
 *
 * Identifiers and UUIDs are fixed (derived from the site address), so
 * installing again replaces the existing profile instead of adding a second.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { loadEnv } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// deploy/update.sh builds into dist.new/ first (GOALSTREAM_DIST_OUT), then swaps it in.
const dist = path.resolve(root, process.env.GOALSTREAM_DIST_OUT || 'dist');
export const WEB_CLIP_FILE = 'goalstream.mobileconfig';
/** The content type iOS needs before it offers to install a profile. */
export const WEB_CLIP_TYPE = 'application/x-apple-aspen-config';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Base64 wrapped at 52 columns, the way Apple's own tools write <data>.
const b64 = (buf) => buf.toString('base64').replace(/.{1,52}/g, '\t\t\t$&\n');

/** Stable UUID (v5-style layout) from a name — same input, same UUID every build. */
function stableUuid(name) {
  const h = createHash('sha1').update(name).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex').toUpperCase();
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

/**
 * The profile for `site` (e.g. https://goalstream.pro) as { body, signed } —
 * signed when `cert` and `key` (PEM file paths) are given.
 */
export async function makeWebClip({ site, cert, key }) {
  const SITE = String(site).replace(/\/+$/, '');
  const host = new URL(SITE).hostname;
  // Reverse-DNS id from the domain: goalstream.pro → pro.goalstream
  const baseId = host.split('.').reverse().join('.');
  // The same icon Safari's own "Add to Home Screen" uses.
  const icon = await readFile(path.join(root, 'public/apple-touch-icon.png'));

  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>PayloadContent</key>
	<array>
		<dict>
			<key>PayloadType</key>
			<string>com.apple.webClip.managed</string>
			<key>PayloadVersion</key>
			<integer>1</integer>
			<key>PayloadIdentifier</key>
			<string>${esc(baseId)}.webclip.icon</string>
			<key>PayloadUUID</key>
			<string>${stableUuid(`${SITE}|webclip`)}</string>
			<key>PayloadDisplayName</key>
			<string>GoalStream</string>
			<key>Label</key>
			<string>GoalStream</string>
			<key>URL</key>
			<string>${esc(SITE)}/?source=webclip</string>
			<key>FullScreen</key>
			<true/>
			<key>IsRemovable</key>
			<true/>
			<key>Precomposed</key>
			<true/>
			<key>Icon</key>
			<data>
${b64(icon)}			</data>
		</dict>
	</array>
	<key>PayloadType</key>
	<string>Configuration</string>
	<key>PayloadVersion</key>
	<integer>1</integer>
	<key>PayloadIdentifier</key>
	<string>${esc(baseId)}.webclip</string>
	<key>PayloadUUID</key>
	<string>${stableUuid(`${SITE}|profile`)}</string>
	<key>PayloadDisplayName</key>
	<string>GoalStream</string>
	<key>PayloadDescription</key>
	<string>Adds the GoalStream icon to your Home Screen. It opens ${esc(host)} full screen, like an app. Nothing else on your device is changed, and you can remove it at any time.</string>
	<key>PayloadOrganization</key>
	<string>GoalStream</string>
	<key>PayloadRemovalDisallowed</key>
	<false/>
</dict>
</plist>
`;

  if (!cert || !key) return { body: Buffer.from(plist), signed: false };
  if (!existsSync(cert) || !existsSync(key)) throw new Error(`[web-clip] WEB_CLIP_CERT / WEB_CLIP_KEY not found: ${cert}, ${key}`);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'web-clip-'));
  try {
    const plain = path.join(dir, 'in.plist'), signed = path.join(dir, 'out.der');
    await writeFile(plain, plist);
    // DER-encoded CMS signature with the chain included — the format iOS expects.
    await promisify(execFile)('openssl', [
      'smime', '-sign', '-nodetach', '-binary', '-outform', 'der',
      '-signer', cert, '-inkey', key, '-certfile', cert,
      '-in', plain, '-out', signed,
    ]);
    return { body: await readFile(signed), signed: true };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// `node scripts/web-clip.mjs` (the last step of npm run build): write the dist/ file.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const env = { ...loadEnv('production', root, ''), ...process.env };
  const site = env.VITE_SITE_URL || 'https://goalstream.pro';
  const { body, signed } = await makeWebClip({ site, cert: env.WEB_CLIP_CERT, key: env.WEB_CLIP_KEY });
  await writeFile(path.join(dist, WEB_CLIP_FILE), body);
  console.log(`[web-clip] ${WEB_CLIP_FILE} for ${site} (${signed ? 'signed' : 'UNSIGNED — set WEB_CLIP_CERT/WEB_CLIP_KEY to sign'})`);
}
