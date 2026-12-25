/**
 * Where the GoalStream backend (ftb_be) lives — the only place the website
 * learns it. Set VITE_API_URL in .env (e.g. http://localhost:3000, or your
 * VPS URL for production) and rebuild; no other code has a server address.
 * Left empty, the site calls its own origin (when both are served together
 * behind one domain / reverse proxy).
 */
const configured = String(import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');

/**
 * `localhost` means "this computer" — on a phone that is the phone itself.
 * So when VITE_API_URL points at localhost / 127.0.0.1 (local development)
 * but the site was opened from another device (e.g. http://192.168.1.20:5173
 * on a phone), the API is reached on the same host the page came from.
 * `VITE_API_URL=auto` does the same always (backend on port 3000).
 */
function resolveApiUrl(): string {
  if (typeof window === 'undefined') return configured;
  const pageHost = window.location.hostname;
  if (configured === 'auto') return `${window.location.protocol}//${pageHost}:3000`;
  if (!configured || configured.startsWith('/')) return configured; // same origin
  // "api.example.com" (no scheme) would otherwise be fetched as a relative path.
  const withScheme = /^[a-z]+:\/\//i.test(configured) ? configured : `${window.location.protocol}//${configured}`;
  try {
    const u = new URL(withScheme);
    const local = ['localhost', '127.0.0.1', '::1', '[::1]'];
    if (local.includes(u.hostname) && !local.includes(pageHost)) {
      u.hostname = pageHost;
    } else if (window.location.protocol === 'https:' && u.protocol === 'http:') {
      // An HTTPS page may not call http:// / ws:// (mixed content) — use HTTPS.
      u.protocol = 'https:';
    }
    return u.toString().replace(/\/+$/, '');
  } catch { /* unparsable: use as given */ }
  return configured;
}

export const API_URL: string = resolveApiUrl();

/** Absolute URL for an API path, e.g. apiUrl('/api/status'). */
export const apiUrl = (path: string) => `${API_URL}${path}`;
