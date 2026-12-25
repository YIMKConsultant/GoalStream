import { exec, one, query } from './pool.js';
import { parseAccess, sectionsOf, type Access, type Permission } from '../permissions.js';

export type Role = 'user' | 'superuser' | 'admin';
export type Client = 'web' | 'mobile';
export const ROLES: Role[] = ['user', 'superuser', 'admin'];

interface UserRow {
  id: number;
  username: string;
  email: string;
  password_hash: string;
  role: Role;
  admin_permissions: string | null;
  status: 'active' | 'disabled';
  daily_watch_limit: number | null;
  notes: string | null;
  failed_login_count: number;
  locked_until: Date | null;
  created_at: Date;
  last_login_at: Date | null;
  last_seen_at: Date | null;
  last_client: Client | null;
}

/** A user as the API returns it — never carries the password hash. */
export interface User {
  id: number;
  username: string;
  email: string;
  role: Role;
  /** Admins: the console sections they can open, at view or edit (server/permissions.ts). [] for everyone else. */
  permissions: Permission[];
  /** Admins: how far, per section — { users: 'view', ads: 'edit' }. Missing = none. {} for everyone else. */
  access: Access;
  status: 'active' | 'disabled';
  /** Kept for older clients: true for admins / paid super users. */
  is_active: boolean;
  is_admin: boolean;
  is_superuser: boolean;
  /** Personal daily limit (null = the role's limit). */
  daily_watch_limit: number | null;
  created_at: string;
  last_login_at: string | null;
  last_seen_at: string | null;
  last_client: Client | null;
}

export interface AdminUser extends User {
  notes: string | null;
  failed_login_count: number;
  locked_until: string | null;
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

function toUser(r: UserRow): User {
  const access = parseAccess(r.role, r.admin_permissions);
  return {
    id: Number(r.id),
    username: r.username,
    email: r.email,
    role: r.role,
    permissions: sectionsOf(access),
    access,
    status: r.status,
    is_active: r.status === 'active',
    is_admin: r.role === 'admin',
    is_superuser: r.role === 'superuser',
    daily_watch_limit: r.daily_watch_limit,
    created_at: iso(r.created_at)!,
    last_login_at: iso(r.last_login_at),
    last_seen_at: iso(r.last_seen_at),
    last_client: r.last_client,
  };
}

function toAdminUser(r: UserRow): AdminUser {
  return { ...toUser(r), notes: r.notes, failed_login_count: r.failed_login_count, locked_until: iso(r.locked_until) };
}

export const users = {
  async get(id: number): Promise<User | null> {
    const r = await one<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
    return r ? toUser(r) : null;
  },

  async getForAdmin(id: number): Promise<AdminUser | null> {
    const r = await one<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
    return r ? toAdminUser(r) : null;
  },

  /** For sign-in only: the row with its hash and lock state. */
  async byLogin(login: string): Promise<UserRow | null> {
    return one<UserRow>('SELECT * FROM users WHERE username = ? OR email = ? LIMIT 1', [login, login.toLowerCase()]);
  },

  async passwordHash(id: number): Promise<string | null> {
    const r = await one<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', [id]);
    return r?.password_hash ?? null;
  },

  async emailTaken(email: string): Promise<boolean> {
    return !!(await one('SELECT 1 FROM users WHERE email = ? LIMIT 1', [email.trim().toLowerCase()]));
  },

  async usernameTaken(username: string): Promise<boolean> {
    return !!(await one('SELECT 1 FROM users WHERE username = ? LIMIT 1', [username.trim()]));
  },

  async byEmail(email: string): Promise<User | null> {
    const r = await one<UserRow>('SELECT * FROM users WHERE email = ? LIMIT 1', [email.trim().toLowerCase()]);
    return r ? toUser(r) : null;
  },

  async unlock(id: number): Promise<void> {
    await exec('UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = ?', [id]);
  },

  async taken(username: string, email: string, exceptId = 0): Promise<boolean> {
    return !!(await one('SELECT 1 FROM users WHERE (username = ? OR email = ?) AND id <> ? LIMIT 1', [username, email, exceptId]));
  },

  async list(filters: { q?: string; role?: string; status?: string; limit?: number } = {}): Promise<AdminUser[]> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filters.q) { where.push('(username LIKE ? OR email LIKE ?)'); params.push(`%${filters.q}%`, `%${filters.q}%`); }
    if (filters.role && ROLES.includes(filters.role as Role)) { where.push('role = ?'); params.push(filters.role); }
    if (filters.status === 'active' || filters.status === 'disabled') { where.push('status = ?'); params.push(filters.status); }
    const sql = `SELECT * FROM users ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`;
    params.push(Math.min(filters.limit ?? 500, 2000));
    return (await query<UserRow>(sql, params)).map(toAdminUser);
  },

  async create(u: { username: string; email: string; password_hash: string; role?: Role; status?: 'active' | 'disabled'; admin_permissions?: string | null }): Promise<User> {
    const res = await exec(
      'INSERT INTO users (username, email, password_hash, role, status, admin_permissions) VALUES (?, ?, ?, ?, ?, ?)',
      // A new admin starts with exactly the permissions given ('' = none), never NULL (= everything).
      [u.username, u.email, u.password_hash, u.role ?? 'user', u.status ?? 'active', u.role === 'admin' ? u.admin_permissions ?? '' : null],
    );
    return (await this.get(res.insertId))!;
  },

  async update(id: number, changes: Partial<{
    username: string; email: string; password_hash: string; role: Role; status: 'active' | 'disabled';
    daily_watch_limit: number | null; notes: string | null; admin_permissions: string | null;
  }>): Promise<AdminUser | null> {
    const fields = Object.entries(changes).filter(([, v]) => v !== undefined);
    if (fields.length) {
      await exec(`UPDATE users SET ${fields.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`, [...fields.map(([, v]) => v), id]);
    }
    return this.getForAdmin(id);
  },

  async delete(id: number): Promise<void> {
    await exec('DELETE FROM users WHERE id = ?', [id]);
  },

  async recordLogin(id: number, client: Client): Promise<void> {
    await exec(
      'UPDATE users SET last_login_at = UTC_TIMESTAMP(), last_seen_at = UTC_TIMESTAMP(), last_client = ?, failed_login_count = 0, locked_until = NULL WHERE id = ?',
      [client, id],
    );
  },

  /** Count a wrong password; lock the account after `max` in a row. Returns minutes locked (0 = not locked). */
  async recordFailure(id: number, max: number, lockMinutes: number): Promise<number> {
    await exec('UPDATE users SET failed_login_count = failed_login_count + 1 WHERE id = ?', [id]);
    const r = await one<{ failed_login_count: number }>('SELECT failed_login_count FROM users WHERE id = ?', [id]);
    if (r && r.failed_login_count >= max) {
      await exec('UPDATE users SET locked_until = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? MINUTE), failed_login_count = 0 WHERE id = ?', [lockMinutes, id]);
      return lockMinutes;
    }
    return 0;
  },

  async touchSeen(id: number, client: Client): Promise<void> {
    await exec('UPDATE users SET last_seen_at = UTC_TIMESTAMP(), last_client = ? WHERE id = ?', [client, id]);
  },

  /** Active admins who can manage admins (Access control at edit) — there must always be one. */
  async countAccessAdmins(): Promise<number> {
    const rows = await query<{ admin_permissions: string | null }>("SELECT admin_permissions FROM users WHERE role = 'admin' AND status = 'active'");
    return rows.filter((r) => parseAccess('admin', r.admin_permissions).access === 'edit').length;
  },

  async countAdmins(): Promise<number> {
    const r = await one<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active'");
    return Number(r?.n ?? 0);
  },

  async counts() {
    const r = await one(`
      SELECT COUNT(*) AS users,
             COALESCE(SUM(role = 'admin'), 0)       AS admins,
             COALESCE(SUM(role = 'superuser'), 0)   AS superusers,
             COALESCE(SUM(status = 'disabled'), 0)  AS disabled,
             COALESCE(SUM(created_at >= UTC_TIMESTAMP() - INTERVAL 7 DAY), 0) AS newThisWeek,
             COALESCE(SUM(last_seen_at >= UTC_TIMESTAMP() - INTERVAL 1 DAY), 0) AS activeToday
      FROM users`);
    const n = (k: string) => Number(r?.[k] ?? 0);
    return { users: n('users'), admins: n('admins'), superusers: n('superusers'), disabled: n('disabled'), newThisWeek: n('newThisWeek'), activeToday: n('activeToday') };
  },
};
