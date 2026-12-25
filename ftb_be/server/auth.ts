import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import fs from 'fs';
import net from 'net';
import path from 'path';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { users, type Client, type User } from './db/users.js';
import { sessions } from './db/sessions.js';
import { dataDir } from './secretBox.js';
import { clientKind } from './presence.js';
import type { Viewer } from './db/watch.js';

/**
 * Passwords, tokens, sessions and the guards protected routes sit behind.
 *
 * A sign-in creates a row in user_sessions and a JWT that carries its id
 * (`sid`). Every authenticated request checks that the session is still open
 * and the account still active, so "sign out", "sign out everywhere", an
 * admin disabling someone or changing a password take effect at once.
 */

// ── Token lifetime ──────────────────────────────────────────────────────────

function parseTtl(raw: string): number {
  const m = /^(\d+)\s*([smhd]?)$/i.exec(raw.trim());
  if (!m) return 30 * 24 * 3600_000;
  const n = Number(m[1]);
  const unit = { s: 1_000, m: 60_000, h: 3600_000, d: 24 * 3600_000, '': 1_000 }[m[2].toLowerCase() as 's'];
  return n * unit;
}
/** How long a sign-in lasts (ACCESS_TOKEN_TTL, default 30 days). */
export const TOKEN_TTL_MS = parseTtl(process.env.ACCESS_TOKEN_TTL || '30d');

// JWT_SECRET from .env when set. Otherwise one is generated on first boot
// into DATA_DIR/jwt-secret, so sign-ins survive a restart.
function loadSecret(): string {
  const configured = (process.env.JWT_SECRET || '').trim();
  if (configured) return configured;
  const file = path.join(dataDir(), 'jwt-secret');
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    const secret = crypto.randomBytes(48).toString('hex');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, secret, { mode: 0o600 });
    return secret;
  }
}
const SECRET = loadSecret();

export const hashPassword = (plain: string) => bcrypt.hash(plain, 10);
export const verifyPassword = (plain: string, hashed: string) => bcrypt.compare(plain, hashed);

// ── Request helpers ─────────────────────────────────────────────────────────

/** Which client made the request: the mobile app tags itself. */
export const requestClient = (req: Request): Client => clientKind(req.get('x-goalstream-client'));

const LOOPBACK = /^(127\.|::1$)/;

/**
 * The client address a trusted proxy reports, from ONE header only
 * (TRUST_PROXY_HEADER, default X-Forwarded-For). Other headers a client
 * sends through the proxy (CF-Connecting-IP, X-Real-IP…) are ignored, so
 * they cannot be used to pick another IP. X-Forwarded-For: the right-most
 * entry — the one the nearest proxy wrote; earlier entries can be forged.
 */
function forwardedIp(req: Request): string | null {
  const name = (process.env.TRUST_PROXY_HEADER || 'x-forwarded-for').trim().toLowerCase();
  const raw = req.headers[name];
  const list = (Array.isArray(raw) ? raw.join(',') : raw ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const ip = (name === 'x-forwarded-for' ? list[list.length - 1] : list[0])?.replace(/^::ffff:/, '');
  return ip && net.isIP(ip) ? ip : null;
}

/**
 * The IP used for guest limits, the rate limit and the password brakes.
 * Forwarding headers can be forged by anyone, so they are only honoured when
 * TRUST_PROXY=true, or when the connection comes from this same machine —
 * i.e. a local reverse proxy (Caddy / nginx) that sets them. Without this,
 * every visitor behind the proxy would share one IP (127.0.0.1) and one
 * guest's matches would use up the daily limit for everyone.
 */
export function trustedIp(req: Request): string {
  const socketIp = (req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
  const trust = /^(1|true|yes)$/i.test(process.env.TRUST_PROXY || '') || LOOPBACK.test(socketIp);
  return (trust && forwardedIp(req)) || socketIp;
}

/**
 * The app's install id (X-GoalStream-Device): a random id created on first
 * launch. App guests are counted per install, so phones sharing one Wi-Fi
 * or mobile-carrier IP each get their own allowance (see db/watch.ts).
 */
export function deviceId(req: Request): string | null {
  const id = String(req.get('x-goalstream-device') ?? '').trim();
  return /^[A-Za-z0-9-]{16,48}$/.test(id) ? id : null;
}

export const requestMeta = (req: Request) => ({
  client: requestClient(req),
  ip: trustedIp(req),
  userAgent: req.get('user-agent') ?? '',
  country: req.get('cf-ipcountry') ?? undefined,
});

// ── Tokens and sessions ─────────────────────────────────────────────────────

/**
 * Keep people signed in while they use the app: a token older than a day is
 * swapped for a fresh one on the same session, and the session's expiry is
 * pushed out again. Only someone away for longer than ACCESS_TOKEN_TTL
 * (30 days by default) has to sign in again.
 */
export async function renewIfOld(req: Request): Promise<string | null> {
  if (!req.user || !req.sid || !req.tokenIat) return null;
  if (Date.now() / 1000 - req.tokenIat < 24 * 3600) return null;
  await sessions.extend(req.sid, TOKEN_TTL_MS);
  return jwt.sign({ sub: String(req.user.id), sid: req.sid }, SECRET, {
    algorithm: 'HS256',
    expiresIn: Math.floor(TOKEN_TTL_MS / 1000),
  });
}

/** Open a session for a user and return the bearer token for it. */
export async function signIn(user: User, req: Request, opts: { mfa?: boolean } = {}): Promise<string> {
  const meta = requestMeta(req);
  const sid = await sessions.create(user.id, TOKEN_TTL_MS, { ...meta, mfa: !!opts.mfa });
  return jwt.sign({ sub: String(user.id), sid }, SECRET, {
    algorithm: 'HS256',
    expiresIn: Math.floor(TOKEN_TTL_MS / 1000),
  });
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
      sid?: string;
      /** When the bearer token was issued (seconds since epoch). */
      tokenIat?: number;
      /** Resolved once per request (null = no valid sign-in). */
      authResolved?: Promise<{ user: User; sid: string; iat: number; mfa: boolean } | null>;
      /** The session was opened with password + emailed code. */
      mfa?: boolean;
    }
  }
}

// last_seen_at is written at most once a minute per user.
const seenAt = new Map<number, number>();

async function resolve(req: Request): Promise<{ user: User; sid: string; iat: number; mfa: boolean } | null> {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return null;
  let payload: jwt.JwtPayload;
  try {
    // Signature is always checked; expiry is checked below so an expired
    // token's session row can be deleted rather than left behind.
    payload = jwt.verify(token, SECRET, { algorithms: ['HS256'], ignoreExpiration: true }) as jwt.JwtPayload;
  } catch {
    return null;
  }
  const sid = typeof payload.sid === 'string' ? payload.sid : '';
  if (!sid) return null;   // tokens from before sessions existed
  if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) {
    await sessions.revoke(sid);
    return null;
  }
  const session = await sessions.validate(sid);
  if (!session || String(session.userId) !== String(payload.sub)) return null;
  const userId = session.userId;
  const user = await users.get(userId);
  if (!user || user.status !== 'active') return null;

  const now = Date.now();
  if ((seenAt.get(user.id) ?? 0) < now - 60_000) {
    seenAt.set(user.id, now);
    if (seenAt.size > 50_000) seenAt.clear();
    users.touchSeen(user.id, requestClient(req)).catch(() => {});
  }
  return { user, sid, iat: typeof payload.iat === 'number' ? payload.iat : 0, mfa: session.mfa };
}

/** The signed-in user, or null. Safe to call many times per request. */
export function authOf(req: Request) {
  if (!req.authResolved) req.authResolved = resolve(req).catch(() => null);
  return req.authResolved;
}

/** Everyone who may watch: a signed-in account, or a guest by app install / IP. */
export async function viewerFor(req: Request): Promise<Viewer> {
  const auth = await authOf(req);
  return {
    userId: auth?.user.id ?? null,
    role: auth?.user.role ?? 'guest',
    personalLimit: auth?.user.daily_watch_limit ?? null,
    ip: trustedIp(req),
    deviceId: auth ? null : deviceId(req),
    client: requestClient(req),
  };
}

type Handler = (req: Request, res: Response, next: NextFunction) => void;
const wrap = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): Handler =>
  (req, res, next) => { fn(req, res, next).catch(next); };

export const requireUser: Handler = wrap(async (req, res, next) => {
  const auth = await authOf(req);
  if (!auth) return res.status(401).json({ detail: 'Invalid or expired token' });
  req.user = auth.user;
  req.sid = auth.sid;
  req.tokenIat = auth.iat;
  req.mfa = auth.mfa;
  next();
});

/**
 * Admin console: the admin role AND a session opened with two-factor sign-in
 * (password + 6-digit code emailed). A stolen password alone — or an admin
 * signed in on the phone app, which has no code step — can't reach it.
 */
export const requireAdmin: Handler = (req, res, next) => {
  requireUser(req, res, () => {
    if (req.user!.role !== 'admin') return res.status(403).json({ detail: 'Admin access required' });
    if (!req.mfa) {
      return res.status(403).json({
        code: 'ADMIN_2FA_REQUIRED',
        detail: 'For the admin console, sign in again on the website — you will get a code by email.',
      });
    }
    next();
  });
};

// ── Password-guessing brakes ───────────────────────────────────────────────

/**
 * Per IP: after MAX_FAILURES wrong passwords in WINDOW_MS, further attempts
 * are refused until the window passes (in memory). Per account: after
 * ACCOUNT_MAX_FAILURES in a row, the account is locked for ACCOUNT_LOCK_MIN
 * minutes (in MySQL — see users.recordFailure).
 */
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;
export const ACCOUNT_MAX_FAILURES = 10;
export const ACCOUNT_LOCK_MIN = 15;
const failures = new Map<string, number[]>();

export function guessingBlocked(ip: string): number {
  const now = Date.now();
  const recent = (failures.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  failures.set(ip, recent);
  if (recent.length < MAX_FAILURES) return 0;
  return Math.ceil((recent[0] + WINDOW_MS - now) / 60000);   // minutes to wait
}

export function recordFailure(ip: string) {
  const list = failures.get(ip) ?? [];
  list.push(Date.now());
  failures.set(ip, list.slice(-MAX_FAILURES));
  if (failures.size > 10_000) failures.delete(failures.keys().next().value!);
}

export const clearFailures = (ip: string) => failures.delete(ip);

// ── Validation ──────────────────────────────────────────────────────────────

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Shared by signup and admin-create so both reject the same inputs. */
export function validateNewAccount(body: any): string | null {
  const username = String(body?.username ?? '').trim();
  const email = String(body?.email ?? '').trim();
  const password = String(body?.password ?? '');
  if (username.length < 3 || username.length > 50) return 'Username must be 3–50 characters';
  if (!/^[A-Za-z0-9_.-]+$/.test(username)) return 'Username may only use letters, numbers, dot, dash and underscore';
  // Reserved for the trap's fake admin logins (server/trap.ts), so no real user is ever mistaken for an attacker.
  if (/^ops-[a-z2-7]{8}$/i.test(username)) return 'That username is not available';
  if (!EMAIL_RE.test(email) || email.length > 255) return 'Enter a valid email address';
  if (password.length < 8) return 'Password must be at least 8 characters';
  if (password.length > 200) return 'Password is too long';
  return null;
}
