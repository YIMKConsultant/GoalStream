import type { NextFunction, Request, Response } from 'express';
import * as securityAlerts from './securityAlerts.js';
import { trustedIp } from './auth.js';

/**
 * Per-IP request cap for the public API, so nobody can script the site's
 * endpoints into a free data feed or hammer the upstream plan through us.
 *
 * RATE_LIMIT_PER_MIN in .env (default 300; 0 turns it off). A page load plus
 * normal browsing stays far below it — the fixtures arrive over the socket,
 * not by polling. Set TRUST_PROXY=true behind nginx / Cloudflare, otherwise
 * every visitor shares the proxy's IP (see trustedIp).
 */
const WINDOW_MS = 60_000;
const hits = new Map<string, { count: number; resetAt: number }>();

function limit(): number {
  const n = Number(process.env.RATE_LIMIT_PER_MIN ?? 300);
  return Number.isFinite(n) && n >= 0 ? n : 300;
}

// Forget finished windows so the map cannot grow without bound.
setInterval(() => {
  const now = Date.now();
  for (const [ip, h] of hits) if (h.resetAt <= now) hits.delete(ip);
}, WINDOW_MS).unref();

export function rateLimit(req: Request, res: Response, next: NextFunction) {
  const max = limit();
  if (max === 0 || req.method === 'OPTIONS') return next();
  const ip = trustedIp(req);
  const now = Date.now();
  let h = hits.get(ip);
  if (!h || h.resetAt <= now) {
    h = { count: 0, resetAt: now + WINDOW_MS };
    hits.set(ip, h);
  }
  h.count += 1;
  if (h.count > max) {
    res.setHeader('Retry-After', String(Math.ceil((h.resetAt - now) / 1000)));
    // Once per window per address is enough for the alert.
    if (h.count === max + 1) securityAlerts.rateLimited({ ip, country: req.get('cf-ipcountry') ?? null, userAgent: req.get('user-agent') ?? null }, req.originalUrl);
    return res.status(429).json({ code: 'RATE_LIMITED', detail: 'Too many requests. Please slow down and try again shortly.' });
  }
  next();
}

/**
 * A separate, stricter cap for one kind of request (e.g. APK downloads),
 * counted per IP on top of the general limit above.
 */
export function createLimiter(opts: { windowMs: number; max: number; message: string }) {
  const seen = new Map<string, { count: number; resetAt: number }>();
  setInterval(() => {
    const now = Date.now();
    for (const [ip, h] of seen) if (h.resetAt <= now) seen.delete(ip);
  }, opts.windowMs).unref();
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = trustedIp(req);
    const now = Date.now();
    let h = seen.get(ip);
    if (!h || h.resetAt <= now) {
      h = { count: 0, resetAt: now + opts.windowMs };
      seen.set(ip, h);
    }
    // A resumed download (Range) continues the same download; don't count it again.
    if (!req.headers.range) h.count += 1;
    if (h.count > opts.max) {
      res.setHeader('Retry-After', String(Math.ceil((h.resetAt - now) / 1000)));
      return res.status(429).json({ code: 'RATE_LIMITED', detail: opts.message });
    }
    next();
  };
}
