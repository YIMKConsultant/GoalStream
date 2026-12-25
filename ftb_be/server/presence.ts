import net from 'net';

/**
 * Live viewer presence — how many people are on the site right now, how many
 * are on a match page, and which country they are browsing from. Feeds the
 * admin Overview tab.
 *
 * Two signals, merged per IP:
 *   - an open Socket.IO connection (every open tab holds one — see
 *     feedHub.ts), which also reports the page it is on via `presence:page`;
 *   - any /api request within ACTIVE_WINDOW seconds.
 *
 * "Watching" means a tab is on /match/:id, or the IP fetched a match's streams
 * recently. The player pulls HLS straight from the upstream CDN, so this
 * server never sees the video itself.
 *
 * Country is resolved once per public IP: the CF-IPCountry header when behind
 * Cloudflare, otherwise ip-api.com (free, no key). Private and loopback
 * addresses are "Local network" and never leave this machine.
 *
 * Telemetry only: the forwarding headers are client-controllable unless a
 * trusted proxy sets them, so none of this may be used for access control.
 */

const ACTIVE_WINDOW = 120;         // seconds an IP stays "online" after its last request
const MAX_TRACKED = 5000;          // hard cap so a scan cannot grow the tables without bound
const GEO_TIMEOUT_MS = 4000;
const WATCH_PATH = /^\/api\/matches\/[^/]+\/streams/;

/** Which GoalStream client a visitor is using. The mobile app tags its
 *  requests (X-GoalStream-Client: mobile) and its socket (?client=mobile). */
export type ClientKind = 'web' | 'mobile';

export function clientKind(value: unknown): ClientKind {
  const v = Array.isArray(value) ? value[0] : value;
  return String(v ?? '').toLowerCase() === 'mobile' ? 'mobile' : 'web';
}

interface Visitor {
  firstSeen: number;
  lastSeen: number;
  lastWatch: number;
  /** Last time this IP was seen from the mobile app (0 = never). */
  lastMobile: number;
  hits: number;
  path: string;
  agent: string;
}

const visitors = new Map<string, Visitor>();
// socket id -> the IP and page of one open tab
const sockets = new Map<string, { ip: string; page: string; since: number; client: ClientKind }>();
const geo = new Map<string, { country: string; code: string }>();
const geoTried = new Set<string>();
// Lookups still on their way, so a caller can wait for one (countryCode).
const geoPending = new Map<string, Promise<void>>();

const now = () => Date.now() / 1000;

/** Best-effort real client IP, honouring the usual proxy headers. */
export function clientIp(headers: Record<string, string | string[] | undefined>, fallback?: string): string {
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.split(',')[0].trim();
  const ip = first(headers['cf-connecting-ip']) || first(headers['x-real-ip']) || first(headers['x-forwarded-for']) || fallback || 'unknown';
  return ip.replace(/^::ffff:/, '');
}

function isLocal(ip: string): boolean {
  if (!net.isIP(ip)) return true;   // "unknown" or malformed — never geo-look it up
  return /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
    || ip === '::1' || /^f[cd]/i.test(ip) || /^fe80:/i.test(ip);
}

function countryOf(ip: string) {
  if (isLocal(ip)) return { country: 'Local network', code: '--' };
  return geo.get(ip) ?? { country: 'Resolving', code: '??' };
}

function resolveCountry(ip: string, hint?: string) {
  if (geoTried.has(ip) || isLocal(ip)) return;
  geoTried.add(ip);
  const code = (hint || '').trim().toUpperCase();
  if (code && code !== 'XX') { geo.set(ip, { country: code, code }); return; }
  // No outside lookups unless switched on: sending visitors' IPs to a third
  // party (over plain http) is a privacy problem, and Cloudflare already says
  // the country (CF-IPCountry). GEO_LOOKUP=ip-api turns the old lookup back on.
  if ((process.env.GEO_LOOKUP ?? '').trim().toLowerCase() !== 'ip-api') { geo.set(ip, { country: 'Unknown', code: '??' }); return; }

  const lookup = fetch(`http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country,countryCode`, {
    signal: AbortSignal.timeout(GEO_TIMEOUT_MS),
  })
    .then((r) => r.json())
    .then((d: any) => {
      if (d?.status === 'success') geo.set(ip, { country: d.country || 'Unknown', code: d.countryCode || '??' });
      else if (!geo.has(ip)) geo.set(ip, { country: 'Unknown', code: '??' });
    })
    // Never clobber a Cloudflare hint we already have with "Unknown".
    .catch(() => { if (!geo.has(ip)) geo.set(ip, { country: 'Unknown', code: '??' }); })
    .finally(() => geoPending.delete(ip));
  geoPending.set(ip, lookup);
}

/**
 * A visitor's two-letter country code, waiting briefly for the lookup on a
 * first visit; null for local addresses or when it cannot be told. For
 * choosing content (videos their country can play) — never access control.
 */
export async function countryCode(ip: string, hint?: string): Promise<string | null> {
  if (isLocal(ip)) return null;
  resolveCountry(ip, hint);
  const pending = geoPending.get(ip);
  if (!geo.has(ip) && pending) await Promise.race([pending, new Promise((r) => setTimeout(r, GEO_TIMEOUT_MS))]);
  const code = geo.get(ip)?.code;
  return code && /^[A-Z]{2}$/.test(code) ? code : null;
}

function prune(t: number) {
  for (const [ip, v] of visitors) if (t - v.lastSeen > ACTIVE_WINDOW * 4) visitors.delete(ip);
  // The geo cache outlives visitors on purpose (a returning viewer resolves for
  // free), but not forever.
  if (geoTried.size > MAX_TRACKED * 2) {
    for (const ip of [...geoTried]) if (!visitors.has(ip)) { geoTried.delete(ip); geo.delete(ip); }
  }
}

/** Record one HTTP request. Cheap and non-blocking. */
export function touch(ip: string, path: string, userAgent = '', countryHint?: string, client: ClientKind = 'web') {
  const t = now();
  resolveCountry(ip, countryHint);
  let v = visitors.get(ip);
  if (!v) {
    if (visitors.size >= MAX_TRACKED) prune(t);
    if (visitors.size >= MAX_TRACKED) return;
    v = { firstSeen: t, lastSeen: t, lastWatch: 0, lastMobile: 0, hits: 0, path, agent: '' };
    visitors.set(ip, v);
  }
  v.lastSeen = t;
  v.hits += 1;
  v.path = path;
  v.agent = userAgent.slice(0, 80);
  if (client === 'mobile') v.lastMobile = t;
  if (WATCH_PATH.test(path)) v.lastWatch = t;
}

export function socketOpened(id: string, ip: string, userAgent = '', countryHint?: string, client: ClientKind = 'web') {
  if (sockets.size >= MAX_TRACKED) return;
  sockets.set(id, { ip, page: '/', since: now(), client });
  touch(ip, 'socket', userAgent, countryHint, client);
}

export function socketPage(id: string, page: unknown) {
  const s = sockets.get(id);
  if (s && typeof page === 'string') s.page = page.slice(0, 200);
}

export function socketClosed(id: string) {
  const s = sockets.get(id);
  if (!s) return;
  sockets.delete(id);
  const v = visitors.get(s.ip);
  if (v) v.lastSeen = now();   // counts as online for one more window, then drops
}

function active() {
  const t = now();
  const ips = new Map<string, { watching: boolean; tabs: number; page: string; mobile: boolean; web: boolean }>();
  for (const s of sockets.values()) {
    const e = ips.get(s.ip) ?? { watching: false, tabs: 0, page: s.page, mobile: false, web: false };
    e.tabs += 1;
    if (s.client === 'mobile') e.mobile = true; else e.web = true;
    if (s.page.startsWith('/match/')) { e.watching = true; e.page = s.page; }
    ips.set(s.ip, e);
  }
  for (const [ip, v] of visitors) {
    if (t - v.lastSeen > ACTIVE_WINDOW) continue;
    const e = ips.get(ip) ?? { watching: false, tabs: 0, page: v.path, mobile: false, web: false };
    if (t - v.lastWatch <= ACTIVE_WINDOW) e.watching = true;
    if (t - v.lastMobile <= ACTIVE_WINDOW) e.mobile = true;
    else if (!e.tabs) e.web = true;
    ips.set(ip, e);
  }
  return ips;
}

/**
 * How many people are on each match page right now, by public match id
 * (one per IP, however many tabs). Feeds "most popular first".
 */
export function viewersByMatch(): Map<string, number> {
  const seen = new Map<string, Set<string>>();
  for (const s of sockets.values()) {
    const id = /^\/match\/([^/?#]+)/.exec(s.page)?.[1];
    if (!id) continue;
    (seen.get(id) ?? seen.set(id, new Set()).get(id)!).add(s.ip);
  }
  return new Map([...seen].map(([id, ips]) => [id, ips.size]));
}

/** Counts only — no IP addresses. */
export function snapshot() {
  const ips = active();
  const byCountry = new Map<string, { country: string; code: string; viewers: number }>();
  for (const ip of ips.keys()) {
    const c = countryOf(ip);
    const key = c.code + c.country;
    const row = byCountry.get(key) ?? { ...c, viewers: 0 };
    row.viewers += 1;
    byCountry.set(key, row);
  }
  const entries = [...ips.values()];
  return {
    online: ips.size,
    watching: entries.filter((e) => e.watching).length,
    tabs: sockets.size,
    // Split by client. A household on one IP using both counts in each.
    mobile: entries.filter((e) => e.mobile).length,
    mobile_watching: entries.filter((e) => e.mobile && e.watching).length,
    web: entries.filter((e) => e.web).length,
    countries: [...byCountry.values()].sort((a, b) => b.viewers - a.viewers),
    window_seconds: ACTIVE_WINDOW,
  };
}

/** Per-visitor detail including IPs — admin only. */
export function detail() {
  const t = now();
  const ips = active();
  const rows = [...ips.entries()].map(([ip, e]) => {
    const v = visitors.get(ip);
    const c = countryOf(ip);
    return {
      ip,
      country: c.country,
      country_code: c.code,
      tabs: e.tabs,
      page: e.page,
      watching: e.watching,
      client: (e.mobile && e.web ? 'both' : e.mobile ? 'mobile' : 'web') as 'web' | 'mobile' | 'both',
      hits: v?.hits ?? 0,
      seconds_since_seen: e.tabs ? 0 : Math.round(t - (v?.lastSeen ?? t)),
      session_seconds: Math.round(t - (v?.firstSeen ?? t)),
      user_agent: v?.agent ?? '',
    };
  });
  rows.sort((a, b) => a.seconds_since_seen - b.seconds_since_seen || b.tabs - a.tabs);
  return { ...snapshot(), visitors: rows };
}

setInterval(() => prune(now()), 60_000).unref();
