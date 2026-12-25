import type { NextFunction, Request, Response } from 'express';

/**
 * Which websites may call this API from a browser.
 *
 * CORS_ORIGINS in .env is a comma-separated list of origins (scheme + host +
 * port, no trailing slash), e.g.
 *   CORS_ORIGINS=http://localhost:5173,https://goalstream.example.com
 * Use * to allow any origin. The mobile app is not a browser and needs no
 * entry here.
 */
export function allowedOrigins(): string[] {
  return (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

/**
 * Local development: the website opened on a phone comes from your PC's
 * Wi-Fi address (e.g. http://192.168.1.20:5173), which changes with the
 * network. With CORS_ALLOW_LAN=true (the default) any private-network
 * address (192.168.x.x, 10.x.x.x, 172.16–31.x.x, localhost) is allowed, so
 * you don't have to edit CORS_ORIGINS every time the IP changes. Set
 * CORS_ALLOW_LAN=false on a public server.
 */
export function lanAllowed(): boolean {
  const flag = (process.env.CORS_ALLOW_LAN ?? '').trim();
  if (flag) return !/^(0|false|no)$/i.test(flag);
  // Unset: on for local development, off as soon as CORS_ORIGINS names a
  // public https site — a production server never trusts LAN pages by accident.
  return !allowedOrigins().some((o) => o.startsWith('https://'));
}

function isLanOrigin(origin: string): boolean {
  if (!lanAllowed()) return false;
  try {
    const { hostname, protocol } = new URL(origin);
    if (protocol !== 'http:' && protocol !== 'https:') return false;
    return hostname === 'localhost' || hostname === '127.0.0.1'
      || /^10\./.test(hostname) || /^192\.168\./.test(hostname) || /^172\.(1[6-9]|2\d|3[01])\./.test(hostname);
  } catch {
    return false;
  }
}

export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // same-origin requests, curl, the mobile app
  const list = allowedOrigins();
  return list.includes('*') || list.includes(origin.replace(/\/+$/, '')) || isLanOrigin(origin);
}

const ALLOWED_HEADERS = 'Authorization, Content-Type, Accept, X-GoalStream-Client';
const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';

export function corsMiddleware(req: Request, res: Response, next: NextFunction) {
  const origin = req.get('origin');
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', ALLOWED_HEADERS);
    res.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS);
    res.setHeader('Access-Control-Max-Age', '600');
    // Lets the website read a renewed sign-in token (see GET /api/auth/me).
    res.setHeader('Access-Control-Expose-Headers', 'X-Access-Token, X-Watch-Limit, X-Watch-Used, X-Watch-Remaining');
  }
  if (req.method === 'OPTIONS') {
    res.status(origin && isAllowedOrigin(origin) ? 204 : 403).end();
    return;
  }
  next();
}
