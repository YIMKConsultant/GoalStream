/**
 * JSON calls that may carry the sign-in token (/api/auth, /api/admin,
 * /api/me, /api/watch and the stream links).
 *
 * Attaches the stored bearer token, and turns a failed response into its
 * `detail` message, so a caller can hand the error straight to a toast. The
 * public feed calls in lib/api.ts need no token and do not go through here.
 */

import { apiUrl } from './config.js';
import { noticeMaintenance } from './maintenance.js';

export const TOKEN_KEY = 'goalstream_token';

export class ApiError extends Error {
  /** The parsed error body, e.g. { code: 'DAILY_LIMIT_REACHED', limit, used, resets_at }. */
  constructor(message: string, public status: number, public data: any = null) {
    super(message);
  }
}

export const USER_KEY = 'goalstream_user';
/** Fired on window when the stored sign-in is deleted (logout, or the server rejected the token). */
export const SIGNED_OUT_EVENT = 'goalstream:signed-out';

export function readToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

/** Delete the token and the cached account from this browser. */
export function clearStoredSession() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch { /* storage blocked */ }
  window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = readToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(apiUrl(`/api${url}`), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError('Can’t connect right now — check your internet connection', 0);
  }
  // The server no longer accepts this token (logged out, expired, disabled,
  // password changed…): delete it here too, so a refresh starts signed out.
  if (res.status === 401 && token && url !== '/auth/login') clearStoredSession();
  void noticeMaintenance(res);

  // A sign-in more than a day old comes back renewed (GET /auth/me), so an
  // active user stays signed in; keep the fresh token.
  const renewed = res.headers.get('x-access-token');
  if (renewed && token && res.ok) {
    try { localStorage.setItem(TOKEN_KEY, renewed); } catch { /* storage blocked */ }
  }

  if (res.status === 204) return undefined as T;

  // An unknown /api route falls through to the SPA's index.html. In practice
  // that means the server predates this endpoint and needs a restart.
  if (!(res.headers.get('content-type') || '').includes('json')) {
    throw new ApiError('This isn’t available right now. Please try again later.', res.status);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.detail || data?.error || `Request failed (${res.status})`, res.status, data);
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  put: <T>(url: string, body: unknown) => request<T>('PUT', url, body),
  patch: <T>(url: string, body: unknown) => request<T>('PATCH', url, body),
  delete: <T = void>(url: string, body?: unknown) => request<T>('DELETE', url, body),
};

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
