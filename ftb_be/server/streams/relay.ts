import { Router, type Request, type Response } from 'express';
import dns from 'dns/promises';
import net from 'net';
import { Readable } from 'stream';
import * as box from '../secretBox.js';

/**
 * HLS relay for the website.
 *
 * Some feed streams only answer when the request carries the provider's
 * Referer (type "referer"), and some are plain http://. A browser can do
 * neither: it cannot set Referer on a cross-site fetch, the CDN's CORS only
 * allows the provider's own site, and an https page may not load http media.
 * The app sets the headers itself; the website plays these through here.
 *
 *   GET /api/relay/:token/:name?
 *
 * The token is the upstream URL, its request headers and an expiry,
 * encrypted and authenticated with the server's master key (secretBox), so
 * only links this server handed out can be fetched — the relay is not an
 * open proxy. Playlists are rewritten so every variant, segment and key
 * they reference comes back through the relay with the same headers and
 * expiry. Addresses on private networks are refused at every hop.
 */

const TOKEN_TTL_MS = 6 * 60 * 60 * 1000;
const PLAYLIST_TIMEOUT_MS = 15_000;
const MEDIA_HEADERS_TIMEOUT_MS = 20_000;
const MAX_PLAYLIST_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
// Upstream request headers a token may carry (lower-case).
const FORWARDED = new Set(['referer', 'origin', 'user-agent', 'cookie', 'authorization']);

interface Ticket { u: string; h?: Record<string, string>; e: number }

const PREFIX = 'enc:v1:';
const toB64Url = (b64: string) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64Url = (s: string) => s.replace(/-/g, '+').replace(/_/g, '/');

function seal(t: Ticket): string {
  return toB64Url(box.encrypt(JSON.stringify(t)).slice(PREFIX.length));
}

function open(token: string): Ticket | null {
  try {
    const t = JSON.parse(box.decrypt(PREFIX + fromB64Url(token))) as Ticket;
    if (typeof t?.u !== 'string' || typeof t.e !== 'number' || t.e < Date.now()) return null;
    return t;
  } catch {
    return null;
  }
}

function pickHeaders(raw: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!raw) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) if (FORWARDED.has(k.toLowerCase())) out[k.toLowerCase()] = v;
  return Object.keys(out).length ? out : undefined;
}

/** The player can't fetch this link itself: it needs a Referer/Origin, or it is plain http. */
export function needsRelay(url: string, headers?: Record<string, string>): boolean {
  if (/^http:\/\//i.test(url)) return true;
  return Object.keys(headers ?? {}).some((k) => ['referer', 'origin', 'cookie', 'authorization'].includes(k.toLowerCase()));
}

/** Site-relative relay path for one stream link, valid for TOKEN_TTL_MS. */
export function relayPath(url: string, headers?: Record<string, string>, name = 'index.m3u8', expires = Date.now() + TOKEN_TTL_MS): string {
  return `/api/relay/${seal({ u: url, h: pickHeaders(headers), e: expires })}/${name}`;
}

// ── Private-network guard ─────────────────────────────────────────────────
//
// Only public internet addresses may be fetched. IPv6 can carry an IPv4
// address inside it (::ffff:7f00:1 is 127.0.0.1, 64:ff9b::a9fe:a9fe is the
// cloud metadata address), so those are unwrapped and checked as IPv4, and
// every other IPv6 address must be ordinary global unicast (2000::/3).

const BLOCKED_V4 = new net.BlockList();
for (const [ip, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) BLOCKED_V4.addSubnet(ip, bits, 'ipv4');

const BLOCKED_V6 = new net.BlockList();
for (const [ip, bits] of [
  ['2001::', 32],        // Teredo (tunnels to any IPv4)
  ['2001:db8::', 32],    // documentation
  ['2001:10::', 28],     // ORCHID
] as const) BLOCKED_V6.addSubnet(ip, bits, 'ipv6');

/** The 8 groups of an IPv6 address as numbers, or null. */
function v6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase().split('%')[0];
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (dotted) {
    if (!net.isIPv4(dotted[1])) return null;
    const [a, b, c, d] = dotted[1].split('.').map(Number);
    s = s.slice(0, -dotted[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = s.split('::');
  if (s.split('::').length > 2) return null;
  const h = head ? head.split(':') : [];
  const t = tail !== undefined && tail ? tail.split(':') : [];
  const fill = s.includes('::') ? 8 - h.length - t.length : 0;
  const all = [...h, ...Array(Math.max(fill, 0)).fill('0'), ...t];
  if (all.length !== 8 || all.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return all.map((g) => parseInt(g, 16));
}

const v4From = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/** True for any address that is not plain public internet. Exported for tests. */
export function privateIp(ip: string): boolean {
  if (net.isIPv4(ip)) return BLOCKED_V4.check(ip, 'ipv4');
  if (!net.isIPv6(ip)) return true;
  const g = v6Groups(ip);
  if (!g) return true;
  const zeros = (n: number) => g.slice(0, n).every((x) => x === 0);
  // IPv4 inside IPv6: mapped (::ffff:a.b.c.d), compatible (::a.b.c.d), NAT64 (64:ff9b::a.b.c.d), 6to4 (2002:aabb:ccdd::).
  if (zeros(5) && (g[5] === 0xffff || g[5] === 0)) return g[6] === 0 && g[7] <= 1 ? true : privateIp(v4From(g[6], g[7]));
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return privateIp(v4From(g[6], g[7]));
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return true;   // local-use NAT64
  if (g[0] === 0x2002) return privateIp(v4From(g[1], g[2]));
  // Everything else must be global unicast 2000::/3, minus the special blocks above.
  if ((g[0] & 0xe000) !== 0x2000) return true;
  return BLOCKED_V6.check(ip, 'ipv6');
}

const hostVerdicts = new Map<string, { ok: boolean; at: number }>();
const VERDICT_TTL_MS = 5 * 60 * 1000;

async function publicHost(hostname: string): Promise<boolean> {
  const host = hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) return !privateIp(host);
  const cached = hostVerdicts.get(host);
  if (cached && Date.now() - cached.at < VERDICT_TTL_MS) return cached.ok;
  let ok = false;
  try {
    const addrs = await dns.lookup(host, { all: true });
    ok = addrs.length > 0 && addrs.every((a) => !privateIp(a.address));
  } catch {
    ok = false;
  }
  if (hostVerdicts.size > 2000) hostVerdicts.clear();
  hostVerdicts.set(host, { ok, at: Date.now() });
  return ok;
}

/** Fetch with the ticket's headers, following redirects only to public hosts. */
async function fetchUpstream(t: Ticket, range: string | undefined, signal: AbortSignal): Promise<{ res: globalThis.Response; url: string } | { error: number }> {
  let url = t.u;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let parsed: URL;
    try { parsed = new URL(url); } catch { return { error: 400 }; }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { error: 400 };
    if (!(await publicHost(parsed.hostname))) return { error: 403 };
    const res = await fetch(url, {
      headers: { ...(t.h ?? {}), accept: '*/*', ...(range ? { range } : {}) },
      redirect: 'manual',
      signal,
    });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (!next) return { res, url };
    url = new URL(next, url).toString();
  }
  return { error: 508 };
}

const isPlaylist = (url: string, contentType: string) =>
  /mpegurl/i.test(contentType) || /\.m3u8?(\?|#|$)/i.test(url);

/** Every URI in the playlist, resolved against it and sent back through the relay. */
export function rewritePlaylist(body: string, base: string, ticket: Ticket): string {
  const wrap = (ref: string) => {
    let abs: URL;
    try { abs = new URL(ref, base); } catch { return ref; }
    // A file name with the right extension helps players that sniff by name.
    const ext = /\.(\w{1,5})$/.exec(abs.pathname)?.[1]?.toLowerCase() ?? 'ts';
    const name = ext === 'm3u8' || ext === 'm3u' ? 'index.m3u8' : `seg.${ext}`;
    return relayPath(abs.toString(), ticket.h, name, ticket.e);
  };
  return body
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_m, ref: string) => `URI="${wrap(ref)}"`);
      return wrap(trimmed);
    })
    .join('\n');
}

export const relayRouter = Router();

relayRouter.get('/:token/:name?', async (req: Request, res: Response) => {
  const ticket = open(String(req.params.token));
  if (!ticket) return res.status(410).json({ detail: 'This stream link has expired. Reload the match page.' });

  const controller = new AbortController();
  res.on('close', () => controller.abort());
  const headersTimer = setTimeout(() => controller.abort(), MEDIA_HEADERS_TIMEOUT_MS);

  try {
    const got = await fetchUpstream(ticket, req.get('range') ?? undefined, controller.signal);
    clearTimeout(headersTimer);
    if ('error' in got) return res.status(got.error).json({ detail: 'Stream source unavailable' });
    const { res: up, url } = got;
    if (!up.ok && up.status !== 206) {
      return res.status(up.status === 404 || up.status === 403 ? up.status : 502).json({ detail: 'Stream source unavailable' });
    }

    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    const contentType = up.headers.get('content-type') ?? '';
    if (isPlaylist(url, contentType)) {
      const timer = setTimeout(() => controller.abort(), PLAYLIST_TIMEOUT_MS);
      const text = await up.text();
      clearTimeout(timer);
      if (text.length > MAX_PLAYLIST_BYTES || !text.trimStart().startsWith('#EXTM3U')) {
        return res.status(502).json({ detail: 'Stream source unavailable' });
      }
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.setHeader('Cache-Control', 'no-cache');
      return res.send(rewritePlaylist(text, url, ticket));
    }

    res.status(up.status);
    res.setHeader('Content-Type', contentType || 'video/mp2t');
    for (const h of ['content-length', 'content-range', 'accept-ranges']) {
      const v = up.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    res.setHeader('Cache-Control', 'private, max-age=30');
    if (!up.body) return res.end();
    Readable.fromWeb(up.body as any)
      .on('error', () => res.destroy())
      .pipe(res);
  } catch {
    clearTimeout(headersTimer);
    if (!res.headersSent) res.status(504).json({ detail: 'Stream source did not answer' });
    else res.destroy();
  }
});
