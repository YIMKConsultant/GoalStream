import { EventEmitter } from 'events';
import type { NextFunction, Request, Response } from 'express';
import { exec, one } from './db/pool.js';
import { authOf } from './auth.js';

/**
 * Maintenance mode: one switch for the whole platform, set from
 * Admin → Settings and kept in MySQL (maintenance_state), so it survives
 * restarts and deploys.
 *
 * While it is on:
 *   - every public API call answers 503 with Retry-After and
 *     X-Robots-Tag: noindex (enforce(), below) — the website, the app and
 *     anyone calling the API directly are all held back by the server;
 *   - the live socket sends no feed, and pushes `maintenance` so open pages
 *     and apps switch to the maintenance screen at once (feedHub.ts);
 *   - sign-in and the admin API stay open, and a signed-in admin can still
 *     use the site to check it before switching back.
 * Switching it off pushes `maintenance` again and a fresh feed, so nobody
 * has to reload.
 */

export interface MaintenanceState {
  enabled: boolean;
  message: string;
  /** Estimated return, ISO (UTC), or null. */
  endsAt: string | null;
  updatedAt: string | null;
  updatedBy: number | null;
}

export const MESSAGE_MAX = 500;
export const DEFAULT_MESSAGE = 'We’re making some improvements to GoalStream. We’ll be back shortly. Thanks for your patience.';

let state: MaintenanceState = { enabled: false, message: '', endsAt: null, updatedAt: null, updatedBy: null };

/** Fires 'change' with the public view whenever the switch, message or time changes. */
export const maintenanceEvents = new EventEmitter();

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

/** Read the saved state. Call once at start-up, before serving requests. */
export async function load(): Promise<void> {
  const row = await one('SELECT enabled, message, ends_at, updated_at, updated_by FROM maintenance_state WHERE id = 1');
  if (!row) return;
  state = {
    enabled: Boolean(row.enabled),
    message: String(row.message ?? ''),
    endsAt: iso(row.ends_at),
    updatedAt: iso(row.updated_at),
    updatedBy: row.updated_by ? Number(row.updated_by) : null,
  };
  if (state.enabled) console.warn('[Maintenance] Maintenance mode is ON — the public API answers 503.');
}

export const isOn = () => state.enabled;
export const current = (): MaintenanceState => ({ ...state });

/**
 * Seconds a client should wait before trying again: until the estimated
 * return when there is one ahead (at least a minute), otherwise 5 minutes.
 */
export function retryAfterSeconds(now = Date.now()): number {
  const end = state.endsAt ? new Date(state.endsAt).getTime() : NaN;
  if (Number.isFinite(end) && end > now) return Math.max(60, Math.ceil((end - now) / 1000));
  return 300;
}

/** What the website and the app are told — the same answer for both. */
export function publicView() {
  return {
    enabled: state.enabled,
    message: state.enabled ? (state.message || DEFAULT_MESSAGE) : '',
    ends_at: state.enabled ? state.endsAt : null,
    retry_after: state.enabled ? retryAfterSeconds() : null,
  };
}

/** Check an admin's input. Returns a message for the first problem, or null. */
export function validate(input: { enabled?: unknown; message?: unknown; ends_at?: unknown }): string | null {
  if (typeof input.enabled !== 'boolean') return 'enabled must be true or false';
  if (input.message !== undefined && typeof input.message !== 'string') return 'The message must be text';
  if (typeof input.message === 'string' && input.message.trim().length > MESSAGE_MAX) return `The message can be at most ${MESSAGE_MAX} characters`;
  if (input.ends_at !== undefined && input.ends_at !== null && input.ends_at !== '') {
    const t = new Date(String(input.ends_at)).getTime();
    if (!Number.isFinite(t)) return 'The estimated return time is not a valid date';
    if (input.enabled && t <= Date.now()) return 'The estimated return time must be in the future';
    if (t > Date.now() + 90 * 86_400_000) return 'The estimated return time must be within 90 days';
  }
  return null;
}

/** Save and announce. `input` must have passed validate(). */
export async function set(input: { enabled: boolean; message?: string; ends_at?: string | null }, userId: number) {
  const message = (input.message ?? '').trim();
  const endsAt = input.ends_at ? new Date(input.ends_at) : null;
  await exec(
    `INSERT INTO maintenance_state (id, enabled, message, ends_at, updated_by) VALUES (1, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), message = VALUES(message), ends_at = VALUES(ends_at), updated_by = VALUES(updated_by)`,
    [input.enabled ? 1 : 0, message, endsAt, userId],
  );
  state = { enabled: input.enabled, message, endsAt: endsAt ? endsAt.toISOString() : null, updatedAt: new Date().toISOString(), updatedBy: userId };
  maintenanceEvents.emit('change', publicView());
}

/**
 * Paths that stay open during maintenance: the status itself, signing in
 * (and the admin's emailed code), the signed-in account, and the admin API
 * (which checks admin + permissions on every route).
 */
const OPEN = [
  /^\/api\/maintenance$/,
  /^\/api\/auth\/(login|login\/verify|login\/resend|me|logout)$/,
  /^\/api\/admin(\/|$)/,
];

export const isOpenPath = (path: string) => OPEN.some((re) => re.test(path));

/** Express middleware for /api: 503 for everything else while maintenance is on (admins pass). */
export function enforce(req: Request, res: Response, next: NextFunction) {
  if (!state.enabled || req.method === 'OPTIONS') return next();
  const path = req.originalUrl.split('?')[0];
  if (isOpenPath(path)) return next();
  const refuse = () => {
    res.setHeader('Retry-After', String(retryAfterSeconds()));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.status(503).json({ code: 'MAINTENANCE', detail: publicView().message, maintenance: publicView() });
  };
  if (!req.get('authorization')) return refuse();
  // A signed-in admin may keep using the site, to check it before switching back.
  authOf(req)
    .then((auth) => (auth?.user.role === 'admin' ? next() : refuse()))
    .catch(() => refuse());
}
