import crypto from 'crypto';
import express, { Router, type Request, type Response } from 'express';
import { exec } from './db/pool.js';
import { alertSecurity, block, credentialsFor, decoyJwtSecret, newTokenId } from './trap.js';
import { trustedIp } from './auth.js';

/**
 * /api/honeypot — where the separate honeypot server (../honeypot) reports
 * what attackers did, and fetches the fake credentials it hands out.
 *
 *   POST /api/honeypot/ingest   a batch of events → security_events (kind 'honeypot')
 *   POST /api/honeypot/tokens   fresh fake credentials that are GoalStream
 *                               tripwires: an attacker who copies them from the
 *                               honeypot and tries them here sets off an alert
 *
 * Only the honeypot can call these: every request is signed with
 * HONEYPOT_SECRET (HMAC-SHA256 over "<timestamp>.<body>") and must be under
 * 5 minutes old. Without HONEYPOT_SECRET the endpoints don't exist (404).
 *
 * Attackers seen on the honeypot are blocked from this API too
 * (HONEYPOT_BLOCK_MINUTES, default 360; 0 = off) — they found the honeypot by
 * scanning, and the real site is next on their list.
 */

const MAX_BATCH = 1000;
const num = (key: string, dflt: number) => {
  const n = Number(process.env[key]);
  return Number.isFinite(n) && n >= 0 ? n : dflt;
};
const secret = () => (process.env.HONEYPOT_SECRET ?? '').trim();

/** "<ts>.<body>" signed with the shared secret, in constant time. Exported for tests. */
export function validSignature(raw: Buffer, ts: string, sig: string, key = secret(), now = Date.now()): boolean {
  if (!key || !/^\d{10,13}$/.test(ts) || !/^[0-9a-f]{64}$/.test(sig)) return false;
  const ms = ts.length === 13 ? Number(ts) : Number(ts) * 1000;
  if (Math.abs(now - ms) > 5 * 60_000) return false;
  const want = crypto.createHmac('sha256', key).update(`${ts}.`).update(raw).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig));
}

const clip = (s: unknown, n: number) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);
const IP_RE = /^[0-9a-fA-F:.]{3,64}$/;

export interface HoneypotEvent {
  at?: string;
  proto: string;
  ip: string;
  port?: number;
  kind?: string;
  severity?: 'low' | 'high';
  summary: string;
  token_id?: string | null;
  client?: string;
  detail?: Record<string, unknown>;
}

/** One event as a security_events row, or null when it's malformed. Exported for tests. */
export function toRow(e: HoneypotEvent, honeypot: string) {
  if (!e || typeof e !== 'object' || !IP_RE.test(String(e.ip ?? '')) || !e.proto || !e.summary) return null;
  const at = e.at && !Number.isNaN(Date.parse(e.at)) ? new Date(e.at) : new Date();
  const detail = { honeypot, kind: clip(e.kind, 20), port: Number(e.port) || null, ...(e.detail && typeof e.detail === 'object' ? e.detail : {}) };
  let json = JSON.stringify(detail);
  if (json.length > 16_000) json = JSON.stringify({ honeypot, kind: detail.kind, port: detail.port, truncated: true });
  return [
    at.toISOString().slice(0, 19).replace('T', ' '),
    'honeypot',
    e.severity === 'high' ? 'high' : 'low',
    /^[a-z2-7]{8}$/.test(String(e.token_id ?? '')) ? e.token_id : null,
    clip(e.proto, 10).toUpperCase(),
    clip(e.summary, 300),
    clip(`${honeypot}${e.port ? `:${e.port}` : ''}`, 120),
    clip(e.ip, 64),
    clip(e.client, 300) || null,
    json,
  ];
}

let minuteStart = Date.now();
let storedThisMinute = 0;

export const honeypotRouter = Router();
// Its own raw body parser: the signature covers the exact bytes, and batches
// are larger than the API's normal 100 kB limit. Mounted before express.json.
honeypotRouter.use(express.raw({ type: '*/*', limit: '4mb' }));

honeypotRouter.use((req, res, next) => {
  if (!secret()) return res.status(404).json({ detail: 'Not found' });
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!validSignature(raw, String(req.get('x-honeypot-timestamp') ?? ''), String(req.get('x-honeypot-signature') ?? ''))) {
    const ip = trustedIp(req);
    alertSecurity({
      type: 'HONEYPOT', key: `hpsig:${ip}`, ip, country: req.get('cf-ipcountry') ?? null, userAgent: req.get('user-agent') ?? null,
      title: `Forged report to the honeypot address from ${ip}`,
      what: 'A request to /api/honeypot came without a valid signature. Either the honeypot\'s secret no longer matches, or someone is probing the endpoint.',
      action: 'If your honeypot stopped reporting, check HONEYPOT_SECRET is the same on both servers. Otherwise nothing: the request was refused.',
    });
    return res.status(401).json({ detail: 'Bad signature' });
  }
  try {
    (req as Request & { json?: unknown }).json = raw.length ? JSON.parse(raw.toString('utf8')) : {};
  } catch {
    return res.status(400).json({ detail: 'Invalid JSON body' });
  }
  next();
});

honeypotRouter.post('/ingest', (req: Request, res: Response) => {
  const body = (req as Request & { json?: any }).json ?? {};
  const honeypot = clip(body.honeypot, 60).replace(/[^\w.-]/g, '') || 'honeypot';
  const events: HoneypotEvent[] = Array.isArray(body.events) ? body.events.slice(0, MAX_BATCH) : [];

  const now = Date.now();
  if (now - minuteStart >= 60_000) { minuteStart = now; storedThisMinute = 0; }
  const room = Math.max(0, num('HONEYPOT_MAX_PER_MIN', 2000) - storedThisMinute);
  const rows = events.map((e) => toRow(e, honeypot)).filter((r): r is NonNullable<typeof r> => !!r);
  const kept = rows.slice(0, room);
  storedThisMinute += kept.length;

  const blockMins = num('HONEYPOT_BLOCK_MINUTES', 360);
  const high: HoneypotEvent[] = [];
  for (const e of events) {
    if (!e || !IP_RE.test(String(e.ip ?? ''))) continue;
    if (blockMins) block(String(e.ip), blockMins, `honeypot ${clip(e.proto, 10)}`);
    if (e.severity === 'high') high.push(e);
  }

  const write = kept.length
    ? exec(
      `INSERT INTO security_events (created_at, kind, severity, token_id, method, path, host, ip, user_agent, detail) VALUES ${kept.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
      kept.flat(),
    )
    : Promise.resolve();
  write.then(() => {
    for (const e of high.slice(0, 50)) {
      const d = (e.detail ?? {}) as Record<string, unknown>;
      alertSecurity({
        type: 'HONEYPOT', key: `hp:${e.ip}:${clip(e.proto, 10)}:${clip(e.kind, 20)}`,
        ip: e.ip, userAgent: e.client ?? null,
        title: `Honeypot ${honeypot}: ${clip(e.proto, 10).toUpperCase()} ${clip(e.kind, 20) || 'event'} from ${e.ip}`,
        what: `${clip(e.summary, 300)} — nothing ran: the honeypot only pretends. The address is blocked from the real site too.`,
        details: {
          Honeypot: honeypot, Service: `${clip(e.proto, 10)}${e.port ? ` port ${e.port}` : ''}`,
          'Malware links': Array.isArray(d.urls) ? (d.urls as string[]).slice(0, 5) : undefined,
          Command: d.command, Image: d.image, 'Container command': d.cmd,
        },
        action: 'Nothing needed. Malware links can be reported to URLhaus (urlhaus.abuse.ch); the address to its host\'s abuse contact.',
      });
    }
    res.json({ ok: true, stored: kept.length, dropped: rows.length - kept.length, invalid: events.length - rows.length });
  }).catch((err) => {
    console.warn('[Honeypot] Could not store events:', err.message);
    res.status(503).json({ detail: 'Could not store the events — keep them and retry' });
  });
});

honeypotRouter.post('/tokens', (req: Request, res: Response) => {
  const body = (req as Request & { json?: any }).json ?? {};
  const count = Math.min(Math.max(Number(body.count) || 20, 1), 100);
  res.json({
    jwt_secret: decoyJwtSecret(),
    tokens: Array.from({ length: count }, () => {
      const id = newTokenId();
      return { id, ...credentialsFor(id) };
    }),
  });
});
