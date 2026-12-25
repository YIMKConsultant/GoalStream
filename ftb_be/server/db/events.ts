import { exec, query } from './pool.js';
import type { Client } from './users.js';

export type AuthEvent =
  | 'signup' | 'login' | 'login_failed' | 'login_locked' | 'login_disabled'
  | 'logout' | 'logout_all' | 'password_changed' | 'session_revoked'
  | 'otp_sent' | 'reset_requested' | 'password_reset' | 'admin_2fa_sent' | 'admin_2fa_failed'
  | 'username_changed' | 'email_change_requested' | 'email_changed' | 'account_deleted';

const iso = (d: any) => (d ? new Date(d).toISOString() : null);

/** Security history (sign-ups, sign-ins, sign-outs, password changes…). Never throws. */
export async function logAuth(event: AuthEvent, e: { userId?: number | null; username?: string | null; client?: Client; ip?: string; userAgent?: string }) {
  try {
    await exec(
      'INSERT INTO auth_events (user_id, username, event, client, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)',
      [e.userId ?? null, e.username?.slice(0, 50) ?? null, event, e.client ?? null, e.ip ?? null, e.userAgent?.slice(0, 255) ?? null],
    );
  } catch (err) {
    console.warn('[DB] Could not record auth event:', (err as Error).message);
  }
}

export async function authHistory(userId: number, limit = 50) {
  const rows = await query('SELECT event, client, ip, user_agent, created_at FROM auth_events WHERE user_id = ? ORDER BY id DESC LIMIT ?', [userId, limit]);
  return rows.map((r) => ({ event: r.event, client: r.client, ip: r.ip, user_agent: r.user_agent, created_at: iso(r.created_at) }));
}

/** Admin actions: who did what to whom. Never throws. */
export async function audit(actor: { id: number; username: string } | null, action: string, target?: { type: string; id: string | number }, details?: unknown, ip?: string) {
  try {
    await exec(
      'INSERT INTO admin_audit_log (actor_id, actor_username, action, target_type, target_id, details, ip) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [actor?.id ?? null, actor?.username ?? null, action, target?.type ?? null, target ? String(target.id) : null, details === undefined ? null : JSON.stringify(details), ip ?? null],
    );
  } catch (err) {
    console.warn('[DB] Could not record audit entry:', (err as Error).message);
  }
}

export async function auditLog(limit = 200) {
  const rows = await query(`
    SELECT a.id, a.actor_username, a.action, a.target_type, a.target_id, a.details, a.ip, a.created_at,
           u.username AS target_username
    FROM admin_audit_log a
    LEFT JOIN users u ON a.target_type = 'user' AND u.id = a.target_id
    ORDER BY a.id DESC LIMIT ?`, [limit]);
  return rows.map((r) => ({
    id: Number(r.id), actor: r.actor_username, action: r.action, target_type: r.target_type, target_id: r.target_id,
    target_username: r.target_username ?? null,
    details: typeof r.details === 'string' ? JSON.parse(r.details) : r.details, ip: r.ip, created_at: iso(r.created_at),
  }));
}
