import crypto from 'crypto';
import { exec, one, query } from './pool.js';
import type { Client } from './users.js';

export interface SessionInfo {
  sid: string;
  client: Client;
  user_agent: string | null;
  ip: string | null;
  country: string | null;
  created_at: string;
  last_used_at: string;
  expires_at: string;
  revoked_at: string | null;
}

const iso = (d: any) => (d ? new Date(d).toISOString() : null);
const toInfo = (r: any): SessionInfo => ({
  sid: r.sid, client: r.client, user_agent: r.user_agent, ip: r.ip, country: r.country,
  created_at: iso(r.created_at)!, last_used_at: iso(r.last_used_at)!, expires_at: iso(r.expires_at)!, revoked_at: iso(r.revoked_at),
});

// last_used_at is written at most once a minute per session.
const lastTouch = new Map<string, number>();

export const sessions = {
  async create(userId: number, ttlMs: number, meta: { client: Client; userAgent?: string; ip?: string; country?: string; mfa?: boolean }): Promise<string> {
    const sid = crypto.randomBytes(16).toString('hex');
    await exec(
      'INSERT INTO user_sessions (sid, user_id, client, user_agent, ip, country, expires_at, mfa) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [sid, userId, meta.client, meta.userAgent?.slice(0, 255) ?? null, meta.ip ?? null, meta.country ?? null, new Date(Date.now() + ttlMs), meta.mfa ? 1 : 0],
    );
    return sid;
  },

  /**
   * The session's user id when it is valid. A session that has expired is
   * deleted on the spot, so a stale token never lingers in the database.
   */
  async validate(sid: string): Promise<{ userId: number; mfa: boolean } | null> {
    const r = await one<{ user_id: number; expired: number; mfa: number }>(
      'SELECT user_id, mfa, (expires_at <= UTC_TIMESTAMP() OR revoked_at IS NOT NULL) AS expired FROM user_sessions WHERE sid = ?',
      [sid],
    );
    if (!r) return null;
    if (Number(r.expired)) {
      await this.revoke(sid);
      return null;
    }
    const now = Date.now();
    if ((lastTouch.get(sid) ?? 0) < now - 60_000) {
      lastTouch.set(sid, now);
      if (lastTouch.size > 20_000) lastTouch.clear();
      exec('UPDATE user_sessions SET last_used_at = UTC_TIMESTAMP() WHERE sid = ?', [sid]).catch(() => {});
    }
    return { userId: Number(r.user_id), mfa: Number(r.mfa) === 1 };
  },

  /** Push a session's expiry out again (sliding sign-in). */
  async extend(sid: string, ttlMs: number): Promise<void> {
    await exec('UPDATE user_sessions SET expires_at = ? WHERE sid = ?', [new Date(Date.now() + ttlMs), sid]);
  },

  /** Sign out one session: its row is deleted, so the token can never be used again. */
  async revoke(sid: string, userId?: number): Promise<boolean> {
    lastTouch.delete(sid);
    const res = await exec(
      `DELETE FROM user_sessions WHERE sid = ?${userId ? ' AND user_id = ?' : ''}`,
      userId ? [sid, userId] : [sid],
    );
    return res.affectedRows > 0;
  },

  /** Sign out everywhere (optionally keeping one session): rows deleted. Returns how many were ended. */
  async revokeAll(userId: number, exceptSid?: string): Promise<number> {
    const res = await exec(
      `DELETE FROM user_sessions WHERE user_id = ?${exceptSid ? ' AND sid <> ?' : ''}`,
      exceptSid ? [userId, exceptSid] : [userId],
    );
    return res.affectedRows;
  },

  async listActive(userId: number): Promise<SessionInfo[]> {
    const rows = await query(
      'SELECT * FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP() ORDER BY last_used_at DESC LIMIT 50',
      [userId],
    );
    return rows.map(toInfo);
  },

  /** Delete every expired (or legacy revoked) session. Runs daily. */
  async purge(): Promise<void> {
    await exec('DELETE FROM user_sessions WHERE revoked_at IS NOT NULL OR expires_at <= UTC_TIMESTAMP()');
  },
};
