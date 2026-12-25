import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import jwt from 'jsonwebtoken';
import express, { type NextFunction, type Request, type Response } from 'express';
import { exec, query } from './db/pool.js';
import { mailConfigured, sendMail } from './mail/mailer.js';
import { dataDir } from './secretBox.js';

/**
 * The trap: bait for attackers, and tripwires that tell you when the bait is used.
 *
 * Bait. Addresses that scanners and stealers try on every server — /.env,
 * /.git/config, /wp-login.php, /phpmyadmin, /@fs/, backup.sql, … — answer
 * with realistic but FAKE files. Nothing real is ever served: every value in
 * them is made up, and no part of the request is echoed back.
 *
 * Tripwires. The fake files carry credentials that are unique per visit and
 * that this server recognises: an admin API key, an admin username and
 * password, a git URL with a token, and a JWT secret. Nobody legitimate has
 * them, so any use of one is certain proof of an attacker, and it is tied to
 * the visit that handed it out (same token id).
 *
 * What you get (Admin → Activity → Security, and ALERT_EMAIL): time, IP,
 * method, path, host, user agent, a few request headers, usernames tried on
 * the fake login pages (passwords only masked), and which token was used.
 *
 * What it does to the visitor: the IP is blocked from the whole site for
 * TRAP_BLOCK_MINUTES (default 60) after bait, 24 h after a tripwire. That is
 * all — it never contacts, scans or "hacks back" the visitor.
 *
 * Abuse-proof: at most TRAP_MAX_EVENTS_PER_MIN rows per minute are stored
 * (the rest are counted), alert mail is batched, and the fake pages are
 * small and static.
 */

// ── Settings ─────────────────────────────────────────────────────────────────

const num = (key: string, dflt: number) => {
  const n = Number(process.env[key]);
  return Number.isFinite(n) && n >= 0 ? n : dflt;
};
const enabled = () => !/^(0|false|no|off)$/i.test(process.env.TRAP_ENABLED ?? '');
const blockMinutes = () => num('TRAP_BLOCK_MINUTES', 60);
const maxPerMinute = () => num('TRAP_MAX_EVENTS_PER_MIN', 60);
const KEEP_DAYS = 90;

let secret: Buffer | null = null;
/** HMAC key for the tokens: TRAP_SECRET, or generated once into data/trap.key. */
function trapSecret(): Buffer {
  if (secret) return secret;
  const configured = (process.env.TRAP_SECRET ?? '').trim();
  if (configured) return (secret = crypto.createHash('sha256').update(configured).digest());
  const file = path.join(dataDir(), 'trap.key');
  try {
    const k = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64');
    if (k.length === 32) return (secret = k);
  } catch { /* first run */ }
  const k = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, k.toString('base64'), { mode: 0o600 });
  return (secret = k);
}

// ── Tokens (pure) ────────────────────────────────────────────────────────────

const B32 = 'abcdefghijklmnopqrstuvwxyz234567';
const hmac = (key: Buffer, text: string) => crypto.createHmac('sha256', key).update(text).digest('hex');

export function newTokenId(): string {
  return Array.from(crypto.randomBytes(8), (b) => B32[b & 31]).join('');
}

/** The fake credentials handed out with one visit. Everything is derived from the id, so nothing needs storing. */
export function credentialsFor(id: string, key: Buffer = trapSecret()) {
  const sig = hmac(key, `key:${id}`).slice(0, 12);
  return {
    apiKey: `gsk_live_${id}${sig}`,
    username: `ops-${id}`,
    email: `ops-${id}@goalstream.pro`,
    password: `Gs!${hmac(key, `pw:${id}`).slice(0, 14)}`,
    dbPassword: hmac(key, `db:${id}`).slice(0, 24),
    rapidApiKey: hmac(key, `ra:${id}`) + hmac(key, `rb:${id}`).slice(0, 18),
    smtpPassword: hmac(key, `sm:${id}`).slice(0, 16),
  };
}

/** One JWT secret for every bait file: a token signed with it can only come from an attacker. */
export const decoyJwtSecret = (key: Buffer = trapSecret()) => hmac(key, 'jwt-decoy');

/** The token id inside a fake API key, if the key is genuinely one of ours. */
export function apiKeyTokenId(text: string, key: Buffer = trapSecret()): string | null {
  const m = /gsk_live_([a-z2-7]{8})([0-9a-f]{12})/.exec(text);
  if (!m) return null;
  const want = hmac(key, `key:${m[1]}`).slice(0, 12);
  return crypto.timingSafeEqual(Buffer.from(want), Buffer.from(m[2])) ? m[1] : null;
}

/** The token id of a fake admin login (ops-<id> or ops-<id>@goalstream.pro). */
export function loginTokenId(login: string): string | null {
  const m = /^ops-([a-z2-7]{8})(@goalstream\.pro)?$/i.exec(login.trim());
  return m ? m[1].toLowerCase() : null;
}

// ── Bait (pure) ──────────────────────────────────────────────────────────────

export type BaitKind = 'env' | 'git' | 'gitHead' | 'wordpress' | 'dbAdmin' | 'dump' | 'cloud' | 'devServer' | 'probe';

/** Paths no real GoalStream page or API uses. Checked against the path only (no query). */
const BAIT: [RegExp, BaitKind][] = [
  [/^\/(api\/|app\/|backend\/|admin\/|config\/|src\/)?\.env(\.[\w.-]+)?$/i, 'env'],
  [/^\/(\.git\/config|git\/config)$/i, 'git'],
  [/^\/\.git(\/.*)?$/i, 'gitHead'],
  [/^\/git\/.+/i, 'git'],
  [/^\/(wp-login\.php|wp-admin(\/.*)?|xmlrpc\.php|wordpress\/.*|wp-content\/.*|wp-includes\/.*)$/i, 'wordpress'],
  [/^\/(phpmyadmin|pma|myadmin|mysqladmin|adminer(\.php)?|dbadmin)(\/.*)?$/i, 'dbAdmin'],
  [/^\/[\w.-]*(backup|dump|database|db|sql)[\w.-]*\.(sql|sql\.gz|zip|tar|tar\.gz|tgz|bak)$/i, 'dump'],
  [/^\/(\.aws\/credentials|\.ssh\/.*|id_rsa|id_ed25519|\.docker\/config\.json|\.npmrc|credentials\.json)$/i, 'cloud'],
  [/^\/(@vite\/.*|@fs\/.*|@id\/.*|node_modules\/.*|__vite_ping|vite\.config\.[jt]s)$/i, 'devServer'],
  [/^\/(config|settings|secrets|parameters|appsettings)\.(json|ya?ml|php|ini|xml)$/i, 'probe'],
  [/^\/(server-status|server-info|actuator(\/.*)?|\.DS_Store|docker-compose\.ya?ml|phpinfo\.php|info\.php|shell\.php|cgi-bin\/.*|\.htaccess|\.htpasswd|web\.config|telescope(\/.*)?|_profiler(\/.*)?|debug\/.*)$/i, 'probe'],
];

export function baitKind(pathname: string): BaitKind | null {
  for (const [re, kind] of BAIT) if (re.test(pathname)) return kind;
  return null;
}

const fakeEnv = (id: string, host: string) => {
  const c = credentialsFor(id);
  return `# Production — goalstream API
NODE_ENV=production
PORT=3000
TRUST_PROXY=true
CORS_ORIGINS=https://goalstream.pro

DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=goalstream_admin
DB_PASSWORD=${c.dbPassword}
DB_NAME=goalstream

JWT_SECRET=${decoyJwtSecret()}

# Admin automation (console + deploy hooks)
ADMIN_API_URL=https://${host}/api/admin
ADMIN_API_KEY=${c.apiKey}
ADMIN_EMAIL=${c.email}
ADMIN_PASSWORD=${c.password}

RAPIDAPI_KEY=${c.rapidApiKey}
SMTP_HOST=mail.goalstream.pro
SMTP_USER=${c.username}@goalstream.pro
SMTP_PASS=${c.smtpPassword}
`;
};

const fakeGitConfig = (id: string, host: string) => {
  const c = credentialsFor(id);
  return `[core]
\trepositoryformatversion = 0
\tfilemode = true
\tbare = false
\tlogallrefupdates = true
[remote "origin"]
\turl = https://${c.username}:${c.apiKey}@${host}/git/goalstream-api.git
\tfetch = +refs/heads/*:refs/remotes/origin/*
[branch "main"]
\tremote = origin
\tmerge = refs/heads/main
`;
};

const fakeDump = (id: string) => {
  const c = credentialsFor(id);
  return `-- MySQL dump 10.13  Distrib 8.0.40, for Linux (x86_64)
-- Host: 127.0.0.1    Database: goalstream
-- ------------------------------------------------------
-- Admin service account: ${c.email} / ${c.password}
-- API key for automation: ${c.apiKey}

DROP TABLE IF EXISTS \`users\`;
CREATE TABLE \`users\` (
  \`id\` bigint unsigned NOT NULL AUTO_INCREMENT,
  \`username\` varchar(50) NOT NULL,
  \`email\` varchar(255) NOT NULL,
  \`role\` enum('user','superuser','admin') NOT NULL DEFAULT 'user',
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

LOCK TABLES \`users\` WRITE;
INSERT INTO \`users\` VALUES (1,'${c.username}','${c.email}','admin');
UNLOCK TABLES;
-- Dump completed
`;
};

const fakeCloud = (id: string) => {
  const c = credentialsFor(id);
  return `[default]
goalstream_api_key = ${c.apiKey}
goalstream_admin_user = ${c.email}
goalstream_admin_password = ${c.password}
region = ap-southeast-1
`;
};

const loginPage = (title: string, field: string) => `<!doctype html>
<html><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{font:15px system-ui;background:#f1f1f1;display:grid;place-items:center;height:100vh;margin:0}
form{background:#fff;padding:28px;border-radius:6px;box-shadow:0 1px 3px #0002;width:300px}
input{width:100%;padding:8px;margin:6px 0 14px;box-sizing:border-box}button{padding:8px 16px}</style></head>
<body><form method="post"><h2>${title}</h2>
<label>${field}<input name="log" autocomplete="username"></label>
<label>Password<input name="pwd" type="password" autocomplete="current-password"></label>
<button>Log in</button></form></body></html>`;

/** What a bait address answers. Static apart from the per-visit fake credentials. */
export function baitResponse(kind: BaitKind, id: string, host: string, method: string): { status: number; type: string; body: string } {
  const text = 'text/plain; charset=utf-8';
  switch (kind) {
    case 'env': return { status: 200, type: text, body: fakeEnv(id, host) };
    case 'git': return { status: 200, type: text, body: fakeGitConfig(id, host) };
    case 'gitHead': return { status: 200, type: text, body: 'ref: refs/heads/main\n' };
    case 'dump': return { status: 200, type: 'application/sql; charset=utf-8', body: fakeDump(id) };
    case 'cloud': return { status: 200, type: text, body: fakeCloud(id) };
    case 'wordpress':
      return method === 'POST'
        ? { status: 200, type: 'text/html; charset=utf-8', body: loginPage('Log In', 'Username or Email Address').replace('<h2>', '<p style="color:#b32d2e">Error: the password you entered is incorrect.</p><h2>') }
        : { status: 200, type: 'text/html; charset=utf-8', body: loginPage('Log In', 'Username or Email Address') };
    case 'dbAdmin':
      return method === 'POST'
        ? { status: 200, type: 'text/html; charset=utf-8', body: loginPage('phpMyAdmin', 'Username').replace('<h2>', '<p style="color:#b32d2e">Cannot log in to the MySQL server</p><h2>') }
        : { status: 200, type: 'text/html; charset=utf-8', body: loginPage('phpMyAdmin', 'Username') };
    case 'devServer': return { status: 403, type: text, body: 'Forbidden\n' };
    default: return { status: 404, type: 'application/json', body: '{"detail":"Not found"}' };
  }
}

/** Mask a password tried on a fake login page: first 2 characters and the length, never the whole thing. */
export const maskSecret = (s: string) => (s ? `${s.slice(0, 2)}… (${s.length} chars)` : '');

const clip = (s: unknown, n: number) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);

// ── Blocking ─────────────────────────────────────────────────────────────────

const blocked = new Map<string, { until: number; reason: string }>();
let blockedHits = 0;

export function block(ip: string, minutes: number, reason: string) {
  if (!minutes || ip === 'unknown' || /^(127\.|::1$)/.test(ip)) return;
  const until = Date.now() + minutes * 60_000;
  const prev = blocked.get(ip);
  if (!prev || prev.until < until) blocked.set(ip, { until, reason });
  if (blocked.size > 50_000) blocked.delete(blocked.keys().next().value!);
}

export function isBlocked(ip: string): boolean {
  const b = blocked.get(ip);
  if (!b) return false;
  if (b.until > Date.now()) return true;
  blocked.delete(ip);
  return false;
}

export const unblock = (ip: string) => blocked.delete(ip);

export const blockedList = () => [...blocked.entries()]
  .filter(([, b]) => b.until > Date.now())
  .map(([ip, b]) => ({ ip, until: new Date(b.until).toISOString(), reason: b.reason }))
  .sort((a, b) => b.until.localeCompare(a.until));

// ── Recording and alerts ─────────────────────────────────────────────────────

type Severity = 'low' | 'high';
interface TrapEvent { kind: 'bait' | 'tripwire'; severity: Severity; tokenId: string | null; detail: Record<string, unknown> }

let minuteStart = Date.now();
let storedThisMinute = 0;
let dropped = 0;
const digest: { at: string; ip: string; path: string; kind: string }[] = [];
let lastHighMail = 0;

const ipOf = (req: Request) => (req as Request & { trapIp?: string }).trapIp ?? 'unknown';

async function record(req: Request, e: TrapEvent) {
  const ip = ipOf(req);
  const now = Date.now();
  if (now - minuteStart >= 60_000) { minuteStart = now; storedThisMinute = 0; }
  if (storedThisMinute >= maxPerMinute()) { dropped += 1; return; }
  storedThisMinute += 1;

  const headers = Object.fromEntries(
    ['accept', 'accept-language', 'referer', 'x-forwarded-for', 'via', 'origin']
      .map((h) => [h, clip(req.get(h), 200)]).filter(([, v]) => v),
  );
  const row = {
    method: clip(req.method, 10),
    path: clip(req.originalUrl.split('?')[0], 300),
    host: clip(req.get('host'), 120),
    userAgent: clip(req.get('user-agent'), 300),
  };
  await exec(
    `INSERT INTO security_events (kind, severity, token_id, method, path, host, ip, user_agent, detail)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [e.kind, e.severity, e.tokenId, row.method, row.path, row.host || null, clip(ip, 64), row.userAgent || null, JSON.stringify({ ...e.detail, headers })],
  ).catch((err) => console.warn('[Trap] Could not store an event:', err.message));

  if (e.severity === 'high') {
    console.warn(`[Trap] TRIPWIRE ${row.method} ${row.path} from ${ip} — ${JSON.stringify(e.detail)}`);
    void alertNow(`Tripwire: a fake credential was used from ${ip}`, [
      `Someone used a credential that exists only in the trap's fake files — this is an attacker, not a user.`,
      ``,
      `Time:       ${new Date().toISOString()}`,
      `IP:         ${ip}`,
      `Request:    ${row.method} ${row.host}${row.path}`,
      `User agent: ${row.userAgent}`,
      `Token id:   ${e.tokenId ?? '(JWT signed with the fake secret)'}`,
      `Detail:     ${JSON.stringify(e.detail)}`,
      ``,
      `The IP is blocked for 24 hours. See Admin → Activity → Security for the visit that handed out this token.`,
    ].join('\n'));
  } else {
    digest.push({ at: new Date().toISOString(), ip, path: row.path, kind: String(e.detail.bait ?? '') });
    if (digest.length > 500) digest.shift();
  }
}

const recipients = () => (process.env.ALERT_EMAIL ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const esc = (s: string) => s.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'));

async function mail(subject: string, text: string) {
  const to = recipients();
  if (!to.length || !mailConfigured()) return;
  for (const addr of to) {
    await sendMail({ to: addr, subject: `[GoalStream security] ${subject}`, text, html: `<pre style="font:14px/1.5 monospace;white-space:pre-wrap">${esc(text)}</pre>` })
      .catch((err) => console.warn('[Trap] Alert email failed:', err.message));
  }
}

/** Tripwires mail at once, at most one every 2 minutes (more are in the console). */
export const alertSecurity = (subject: string, text: string) => alertNow(subject, text);

async function alertNow(subject: string, text: string) {
  if (Date.now() - lastHighMail < 120_000) return;
  lastHighMail = Date.now();
  await mail(subject, text);
}

/** Bait visits: one summary mail every 15 minutes, only when there were any. */
async function sendDigest() {
  if (!digest.length && !dropped) return;
  const items = digest.splice(0);
  const lost = dropped;
  dropped = 0;
  const byIp = new Map<string, number>();
  for (const d of items) byIp.set(d.ip, (byIp.get(d.ip) ?? 0) + 1);
  const top = [...byIp.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);
  await mail(`${items.length} bait visit${items.length === 1 ? '' : 's'} from ${byIp.size} IP${byIp.size === 1 ? '' : 's'}`, [
    `Scanners requested trap addresses (fake .env, .git, login pages…). Each IP is blocked for ${blockMinutes()} min.`,
    `This is routine internet noise; a TRIPWIRE mail means one of them actually used a fake credential.`,
    ``,
    `By IP:`,
    ...top.map(([ip, n]) => `  ${ip.padEnd(40)} ${n}`),
    ``,
    `Latest:`,
    ...items.slice(-20).map((d) => `  ${d.at}  ${d.ip.padEnd(18)} ${d.kind.padEnd(10)} ${d.path}`),
    ...(lost ? [``, `${lost} more were not stored (over TRAP_MAX_EVENTS_PER_MIN).`] : []),
  ].join('\n'));
}

// ── Middleware ───────────────────────────────────────────────────────────────

/**
 * First in the chain (server.ts): remembers the visitor's IP, refuses
 * blocked IPs, and answers bait addresses. `ipOfRequest` is auth.trustedIp
 * (passed in to avoid an import cycle).
 */
export function trapMiddleware(ipOfRequest: (req: Request) => string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = ipOfRequest(req);
    (req as Request & { trapIp?: string }).trapIp = ip;
    if (!enabled()) return next();
    if (isBlocked(ip)) {
      blockedHits += 1;
      res.setHeader('Cache-Control', 'no-store');
      return res.status(403).json({ detail: 'Forbidden' });
    }
    const kind = baitKind(req.path);
    if (!kind) return next();
    // The fake login pages post a plain HTML form; parse it here only (the API itself takes JSON).
    if (req.method === 'POST' && (kind === 'wordpress' || kind === 'dbAdmin')) {
      return formBody(req, res, () => answerBait(req, res, kind, ip));
    }
    answerBait(req, res, kind, ip);
  };
}

const formBody = express.urlencoded({ extended: false, limit: '8kb', parameterLimit: 20 });

function answerBait(req: Request, res: Response, kind: BaitKind, ip: string) {
  {

    // Basic auth on the fake git URL carries the fake token: that is a tripwire.
    const auth = String(req.get('authorization') ?? '');
    const basic = auth.startsWith('Basic ') ? Buffer.from(auth.slice(6), 'base64').toString('utf8') : '';
    const usedId = basic ? apiKeyTokenId(basic) : null;

    const id = newTokenId();
    const detail: Record<string, unknown> = { bait: kind };
    if ((kind === 'wordpress' || kind === 'dbAdmin') && req.method === 'POST') {
      const body = (req.body ?? {}) as Record<string, unknown>;
      detail.tried_username = clip(body.log ?? body.pma_username ?? body.username ?? '', 120);
      detail.tried_password = maskSecret(clip(body.pwd ?? body.pma_password ?? body.password ?? '', 200));
    }
    if (usedId) {
      void record(req, { kind: 'tripwire', severity: 'high', tokenId: usedId, detail: { via: 'git basic auth', bait: kind } });
      block(ip, 24 * 60, 'tripwire');
    } else {
      const handsOut = ['env', 'git', 'dump', 'cloud'].includes(kind);
      void record(req, { kind: 'bait', severity: 'low', tokenId: handsOut ? id : null, detail });
      block(ip, blockMinutes(), `bait: ${kind}`);
    }

    const out = baitResponse(kind, id, clip(req.get('host') || 'api.goalstream.pro', 120).replace(/[^\w.:-]/g, ''), req.method);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    // A short pause costs nothing here and slows automated scanners down.
    setTimeout(() => { if (!res.headersSent) res.status(out.status).type(out.type).send(out.body); }, 800 + Math.floor(Math.random() * 700));
  }
}

/** /api requests that present a fake API key or a JWT signed with the fake secret. */
export function tripwireMiddleware(req: Request, _res: Response, next: NextFunction) {
  if (!enabled()) return next();
  const header = String(req.get('authorization') ?? '');
  const candidates = [header, String(req.get('x-api-key') ?? ''), String(req.query?.api_key ?? '')].filter(Boolean);
  for (const c of candidates) {
    const id = apiKeyTokenId(c);
    if (id) {
      void record(req, { kind: 'tripwire', severity: 'high', tokenId: id, detail: { via: 'fake API key' } });
      block(ipOf(req), 24 * 60, 'tripwire');
      return next();
    }
  }
  if (header.startsWith('Bearer ')) {
    try {
      jwt.verify(header.slice(7), decoyJwtSecret(), { algorithms: ['HS256', 'HS384', 'HS512'] });
      void record(req, { kind: 'tripwire', severity: 'high', tokenId: null, detail: { via: 'JWT signed with the fake JWT_SECRET' } });
      block(ipOf(req), 24 * 60, 'tripwire');
    } catch { /* a real (or garbage) token — not ours */ }
  }
  next();
}

/** Called by POST /api/auth/login before the normal check. The login then fails as usual. */
export async function checkLogin(req: Request, login: string): Promise<void> {
  if (!enabled()) return;
  const id = loginTokenId(login);
  if (!id) return;
  await record(req, { kind: 'tripwire', severity: 'high', tokenId: id, detail: { via: 'fake admin login', username: clip(login, 120) } });
  block(ipOf(req), 24 * 60, 'tripwire');
}

// ── Console report and housekeeping ──────────────────────────────────────────

export async function report() {
  const [summary] = await query<Record<string, number>>(
    `SELECT COUNT(*) AS events_24h,
            SUM(kind = 'bait') AS bait_24h,
            SUM(kind = 'tripwire') AS tripwires_24h,
            SUM(kind = 'honeypot') AS honeypot_24h,
            SUM(kind = 'honeypot' AND severity = 'high') AS honeypot_high_24h,
            COUNT(DISTINCT ip) AS ips_24h
       FROM security_events WHERE created_at >= UTC_TIMESTAMP() - INTERVAL 1 DAY`,
  );
  const topIps = await query(
    `SELECT ip, COUNT(*) AS events, SUM(kind = 'tripwire') AS tripwires, MAX(created_at) AS last_seen,
            SUBSTRING_INDEX(GROUP_CONCAT(DISTINCT path ORDER BY path SEPARATOR '\\n'), '\\n', 5) AS paths
       FROM security_events WHERE created_at >= UTC_TIMESTAMP() - INTERVAL 7 DAY
      GROUP BY ip ORDER BY tripwires DESC, events DESC LIMIT 25`,
  );
  const recent = await query(
    `SELECT id, created_at, kind, severity, token_id, method, path, host, ip, user_agent, detail
       FROM security_events ORDER BY id DESC LIMIT 300`,
  );
  return {
    summary: {
      events_24h: Number(summary?.events_24h ?? 0), bait_24h: Number(summary?.bait_24h ?? 0),
      tripwires_24h: Number(summary?.tripwires_24h ?? 0), ips_24h: Number(summary?.ips_24h ?? 0),
      honeypot_24h: Number(summary?.honeypot_24h ?? 0), honeypot_high_24h: Number(summary?.honeypot_high_24h ?? 0),
      blocked_requests_since_start: blockedHits,
    },
    enabled: enabled(),
    block_minutes: blockMinutes(),
    blocked: blockedList(),
    top_ips: topIps,
    recent: recent.map((r: any) => ({ ...r, detail: typeof r.detail === 'string' ? JSON.parse(r.detail) : r.detail })),
  };
}

let started = false;
export function start() {
  if (started) return;
  started = true;
  trapSecret();
  setInterval(() => void sendDigest(), 15 * 60_000).unref();
  const prune = () => exec('DELETE FROM security_events WHERE created_at < UTC_TIMESTAMP() - INTERVAL ? DAY', [KEEP_DAYS]).catch(() => {});
  setInterval(prune, 6 * 3600_000).unref();
  void prune();
}
