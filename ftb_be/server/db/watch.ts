import { exec, one, query } from './pool.js';
import type { Client, Role } from './users.js';

/**
 * Daily watch limits — "how many different matches may this viewer open
 * today". Each opened match takes one slot in watch_grants; opening the same
 * match again the same day is free. Accounts are counted per user (a user
 * cannot dodge the limit with another device). Guests on the website are
 * counted per IP (a new tab does not help); guests on the app per install,
 * so phones sharing one Wi-Fi or carrier IP each get their own allowance.
 * Because a reinstall gives a new install id, guests on one IP can open at
 * most GUEST_IP_DAILY_CAP matches a day between them.
 *
 * Values: -1 = unlimited · 0 = blocked (cannot watch) · n = n matches per day.
 * Admins are always unlimited.
 */

export type LimitRole = 'guest' | 'user' | 'superuser';
export const LIMIT_ROLES: LimitRole[] = ['guest', 'user', 'superuser'];
export const UNLIMITED = -1;

const DEFAULTS: Record<LimitRole, number> = { guest: 1, user: 3, superuser: 10 };

/** The timezone whose midnight resets the daily limits (DAILY_RESET_TIMEZONE). */
export function resetTimezone(): string {
  const tz = (process.env.DAILY_RESET_TIMEZONE || 'Asia/Kuala_Lumpur').trim();
  try { new Intl.DateTimeFormat('en-CA', { timeZone: tz }); return tz; } catch { return 'UTC'; }
}

// Building an Intl formatter is costly and today() runs on every request
// (watch limits, visitor stats): keep one per timezone.
let dayFormat: { tz: string; fmt: Intl.DateTimeFormat } | null = null;

/** Today's date (YYYY-MM-DD) in the reset timezone. */
export function today(now = new Date()): string {
  const tz = (process.env.DAILY_RESET_TIMEZONE || 'Asia/Kuala_Lumpur').trim();
  if (dayFormat?.tz !== tz) {
    dayFormat = { tz, fmt: new Intl.DateTimeFormat('en-CA', { timeZone: resetTimezone(), year: 'numeric', month: '2-digit', day: '2-digit' }) };
  }
  return dayFormat.fmt.format(now);
}

/** Milliseconds the reset timezone is ahead of UTC at instant t. */
function tzOffset(t: number): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: resetTimezone(), hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(t)).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(t / 1000) * 1000;
}

/** When the current day ends (next midnight in the reset timezone), as ISO. */
export function resetsAt(now = new Date()): string {
  const [y, m, d] = today(now).split('-').map(Number);
  const midnightAsUtc = Date.UTC(y, m - 1, d + 1);
  let t = midnightAsUtc - tzOffset(midnightAsUtc);
  t = midnightAsUtc - tzOffset(t);   // second pass settles DST edges
  return new Date(t).toISOString();
}

// Role limits change rarely and are read on every watch — cache for 30 s.
let cache: { at: number; values: Record<LimitRole, number> } | null = null;

export const limits = {
  async all(): Promise<Record<LimitRole, number>> {
    if (cache && Date.now() - cache.at < 30_000) return cache.values;
    const rows = await query<{ role: LimitRole; daily_limit: number }>('SELECT role, daily_limit FROM watch_limits');
    const values = { ...DEFAULTS };
    for (const r of rows) values[r.role] = Number(r.daily_limit);
    cache = { at: Date.now(), values };
    return values;
  },

  async detailed() {
    const rows = await query(`
      SELECT l.role, l.daily_limit, l.updated_at, u.username AS updated_by
      FROM watch_limits l LEFT JOIN users u ON u.id = l.updated_by`);
    return LIMIT_ROLES.map((role) => {
      const r = rows.find((x) => x.role === role);
      return {
        role,
        daily_limit: r ? Number(r.daily_limit) : DEFAULTS[role],
        updated_at: r?.updated_at ? new Date(r.updated_at).toISOString() : null,
        updated_by: r?.updated_by ?? null,
      };
    });
  },

  async set(values: Partial<Record<LimitRole, number>>, actorId: number): Promise<void> {
    for (const [role, limit] of Object.entries(values)) {
      if (!LIMIT_ROLES.includes(role as LimitRole)) continue;
      await exec(
        `INSERT INTO watch_limits (role, daily_limit, updated_by) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE daily_limit = VALUES(daily_limit), updated_by = VALUES(updated_by)`,
        [role, limit, actorId],
      );
    }
    cache = null;
  },
};

export function isValidLimit(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= -1 && v <= 10_000;
}

/** Who is watching: a signed-in account, or a guest identified by app install or IP. */
export interface Viewer {
  userId: number | null;
  role: Role | 'guest';
  /** Personal override from users.daily_watch_limit (null = role default). */
  personalLimit: number | null;
  ip: string;
  /** The app's install id for guests (X-GoalStream-Device); null on the website. */
  deviceId: string | null;
  client: Client;
}

export interface Quota {
  role: Role | 'guest';
  /** -1 unlimited, 0 blocked, n per day. */
  limit: number;
  used: number;
  /** null when unlimited. */
  remaining: number | null;
  day: string;
  resets_at: string;
  /** Matches already opened today — reopening these is free. */
  watched_today: string[];
}

function subject(v: Viewer): { type: 'guest' | 'user'; key: string } {
  if (v.userId) return { type: 'user', key: String(v.userId) };
  return { type: 'guest', key: v.deviceId ? `d:${v.deviceId}` : v.ip };
}

/** Matches all guests on one IP may open per day (GUEST_IP_DAILY_CAP, default 20; 0 = no cap). */
function guestIpCap(): number {
  const n = Number(process.env.GUEST_IP_DAILY_CAP ?? 20);
  return Number.isInteger(n) && n >= 0 ? n : 20;
}

/**
 * An app guest's network has used up GUEST_IP_DAILY_CAP today — the brake on
 * reinstalling the app for a new install id. Website guests are keyed by IP
 * already, and accounts are never capped by network.
 */
export async function guestNetworkFull(v: Viewer): Promise<boolean> {
  const cap = guestIpCap();
  if (v.userId || !v.deviceId || cap === 0) return false;
  const row = await one<{ n: number }>(
    "SELECT COUNT(*) AS n FROM watch_grants WHERE day = ? AND subject_type = 'guest' AND ip = ?",
    [today(), v.ip],
  );
  return Number(row?.n ?? 0) >= cap;
}

async function effectiveLimit(v: Viewer): Promise<number> {
  if (v.role === 'admin') return UNLIMITED;
  if (v.userId && v.personalLimit !== null && v.personalLimit !== undefined) return v.personalLimit;
  const all = await limits.all();
  return all[v.role as LimitRole] ?? DEFAULTS.guest;
}

export async function quota(v: Viewer): Promise<Quota> {
  const day = today();
  const s = subject(v);
  const limit = await effectiveLimit(v);
  const rows = await query<{ match_id: string }>(
    'SELECT match_id FROM watch_grants WHERE day = ? AND subject_type = ? AND subject_key = ? ORDER BY id',
    [day, s.type, s.key],
  );
  const used = rows.length;
  return {
    role: v.role,
    limit,
    used,
    remaining: limit === UNLIMITED ? null : Math.max(limit - used, 0),
    day,
    resets_at: resetsAt(),
    watched_today: rows.map((r) => r.match_id),
  };
}

/** 'network' = the guest's own limit has room, but their IP's guest cap is used up. */
export type RefusalReason = 'limit' | 'blocked' | 'network';

export type Decision =
  | { ok: true; quota: Quota; newlyUsed: boolean }
  | { ok: false; reason: RefusalReason; quota: Quota };

/**
 * Open a match for a viewer: allowed when it was already opened today, or
 * there is a free slot (which it then takes). The check-and-take is done with
 * INSERT IGNORE on a unique key, so two tabs racing cannot both slip past.
 */
export async function openMatch(v: Viewer, match: { id: string; label?: string; league?: string }): Promise<Decision> {
  const day = today();
  const s = subject(v);
  const limit = await effectiveLimit(v);
  const q = await quota(v);

  // 0 = blocked: nothing plays, not even a match opened earlier today.
  if (limit === 0) {
    await recordDenial(v, 'blocked', match.id, day);
    return { ok: false, reason: 'blocked', quota: q };
  }
  if (q.watched_today.includes(match.id)) return { ok: true, quota: q, newlyUsed: false };
  if (limit !== UNLIMITED && q.used >= limit) {
    await recordDenial(v, 'limit', match.id, day);
    return { ok: false, reason: 'limit', quota: q };
  }
  if (await guestNetworkFull(v)) {
    await recordDenial(v, 'limit', match.id, day);
    return { ok: false, reason: 'network', quota: q };
  }

  await exec(
    `INSERT IGNORE INTO watch_grants (day, subject_type, subject_key, user_id, ip, client, match_id, match_label, league)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [day, s.type, s.key, v.userId, v.ip, v.client, match.id.slice(0, 191), match.label?.slice(0, 255) ?? null, match.league?.slice(0, 191) ?? null],
  );

  // Re-count: if a parallel request took the last slot first, undo ours.
  const after = await quota(v);
  if (limit !== UNLIMITED && after.used > limit) {
    await exec('DELETE FROM watch_grants WHERE day = ? AND subject_type = ? AND subject_key = ? AND match_id = ?', [day, s.type, s.key, match.id]);
    await recordDenial(v, 'limit', match.id, day);
    return { ok: false, reason: 'limit', quota: await quota(v) };
  }
  return { ok: true, quota: after, newlyUsed: true };
}

export async function hasGrantToday(v: Viewer, matchId: string): Promise<boolean> {
  const s = subject(v);
  return !!(await one('SELECT 1 FROM watch_grants WHERE day = ? AND subject_type = ? AND subject_key = ? AND match_id = ?', [today(), s.type, s.key, matchId]));
}

async function recordDenial(v: Viewer, reason: 'limit' | 'blocked', matchId: string, day: string) {
  try {
    await exec(
      'INSERT INTO watch_denials (day, subject_type, user_id, ip, role, reason, client, match_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [day, v.userId ? 'user' : 'guest', v.userId, v.ip, v.role, reason, v.client, matchId.slice(0, 191)],
    );
  } catch { /* statistics only */ }
}

// ── Viewing time (player heartbeats) ────────────────────────────────────────

/** Start or continue a viewing session; returns its id. `seconds` = time since the last ping. */
export async function ping(v: Viewer, p: { sessionId?: number; matchId: string; label?: string; league?: string; server?: string; seconds: number }): Promise<number> {
  const seconds = Math.max(0, Math.min(Math.round(p.seconds), 120)); // a ping covers at most 2 min
  if (p.sessionId) {
    const res = await exec(
      `UPDATE watch_sessions SET seconds_watched = seconds_watched + ?, last_ping_at = UTC_TIMESTAMP()
       WHERE id = ? AND match_id = ? AND (user_id <=> ?) AND last_ping_at > UTC_TIMESTAMP() - INTERVAL 10 MINUTE`,
      [seconds, p.sessionId, p.matchId, v.userId],
    );
    if (res.affectedRows > 0) return p.sessionId;
  }
  const res = await exec(
    `INSERT INTO watch_sessions (user_id, ip, client, match_id, match_label, league, stream_server, seconds_watched)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [v.userId, v.ip, v.client, p.matchId.slice(0, 191), p.label?.slice(0, 255) ?? null, p.league?.slice(0, 191) ?? null, p.server?.slice(0, 100) ?? null, seconds],
  );
  return res.insertId;
}

// ── Per-user summaries (admin) ──────────────────────────────────────────────

export async function userWatchSummary(userId: number) {
  const today_ = today();
  const [todayRows, totals, recent] = await Promise.all([
    query('SELECT match_id, match_label, league, client, created_at FROM watch_grants WHERE subject_type = ? AND subject_key = ? AND day = ? ORDER BY id', ['user', String(userId), today_]),
    one(`SELECT COUNT(*) AS sessions, COALESCE(SUM(seconds_watched), 0) AS seconds
         FROM watch_sessions WHERE user_id = ? AND started_at >= UTC_TIMESTAMP() - INTERVAL 30 DAY`, [userId]),
    query(`SELECT match_label, league, client, stream_server, started_at, seconds_watched
           FROM watch_sessions WHERE user_id = ? ORDER BY id DESC LIMIT 20`, [userId]),
  ]);
  return {
    today: todayRows.map((r) => ({ match_id: r.match_id, match_label: r.match_label, league: r.league, client: r.client, at: new Date(r.created_at).toISOString() })),
    last30: { sessions: Number(totals?.sessions ?? 0), minutes: Math.round(Number(totals?.seconds ?? 0) / 60) },
    recent: recent.map((r) => ({
      match_label: r.match_label, league: r.league, client: r.client, server: r.stream_server,
      started_at: new Date(r.started_at).toISOString(), minutes: Math.round(Number(r.seconds_watched) / 60),
    })),
  };
}
