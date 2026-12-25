import { exec, one, query, transaction } from './pool.js';
import type { Client } from './users.js';

/**
 * Support tickets: the contact form on a user's profile opens one, and the
 * user and the admins then write back and forth (support_tickets +
 * support_messages in database/schema.sql).
 */

export const CATEGORIES = ['general', 'account', 'streaming', 'scores', 'billing', 'bug', 'other'] as const;
export const STATUSES = ['open', 'answered', 'resolved', 'closed'] as const;
export const PRIORITIES = ['low', 'normal', 'high'] as const;
export type Category = typeof CATEGORIES[number];
export type TicketStatus = typeof STATUSES[number];
export type Priority = typeof PRIORITIES[number];

export interface Ticket {
  id: number;
  subject: string;
  category: Category;
  status: TicketStatus;
  priority: Priority;
  client: Client | null;
  unread: boolean;          // for whoever is asking: user_unread for the user, admin_unread for admins
  created_at: string;
  updated_at: string;
  last_message_at: string;
  closed_at: string | null;
  message_count: number;
  preview: string;          // start of the latest message
}

export interface AdminTicket extends Ticket {
  user: { id: number; username: string; email: string; role: string } | null;
}

export interface Message {
  id: number;
  author_role: 'user' | 'admin';
  author: string | null;    // username; admins see every name, users see "GoalStream Support" for admins
  body: string;
  created_at: string;
}

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

const SELECT = `
  SELECT t.*, u.username, u.email, u.role AS user_role,
    (SELECT COUNT(*) FROM support_messages m WHERE m.ticket_id = t.id) AS message_count,
    (SELECT LEFT(m.body, 140) FROM support_messages m WHERE m.ticket_id = t.id ORDER BY m.id DESC LIMIT 1) AS preview
  FROM support_tickets t LEFT JOIN users u ON u.id = t.user_id`;

function toTicket(r: any, as: 'user' | 'admin'): AdminTicket {
  return {
    id: Number(r.id), subject: r.subject, category: r.category, status: r.status, priority: r.priority, client: r.client,
    unread: Boolean(as === 'admin' ? r.admin_unread : r.user_unread),
    created_at: iso(r.created_at)!, updated_at: iso(r.updated_at)!, last_message_at: iso(r.last_message_at)!,
    closed_at: iso(r.closed_at), message_count: Number(r.message_count) || 0, preview: r.preview ?? '',
    user: r.username ? { id: Number(r.user_id), username: r.username, email: r.email, role: r.user_role } : null,
  };
}

const forUser = (t: AdminTicket): Ticket => { const { user: _u, ...rest } = t; return rest; };

export const tickets = {
  /** Opens a ticket with its first message; returns its id. */
  async create(userId: number, t: { subject: string; category: Category; body: string; client: Client }): Promise<number> {
    return transaction(async (conn) => {
      const [res]: any = await conn.query(
        'INSERT INTO support_tickets (user_id, subject, category, client) VALUES (?, ?, ?, ?)',
        [userId, t.subject, t.category, t.client]);
      await conn.query(
        "INSERT INTO support_messages (ticket_id, author_id, author_role, body) VALUES (?, ?, 'user', ?)",
        [res.insertId, userId, t.body]);
      return Number(res.insertId);
    });
  },

  /** How many tickets / messages this user wrote in the last 24 h — for the spam guard. */
  async recentByUser(userId: number) {
    const r = await one(
      `SELECT (SELECT COUNT(*) FROM support_tickets WHERE user_id = ? AND created_at > UTC_TIMESTAMP() - INTERVAL 1 DAY) AS tickets,
              (SELECT COUNT(*) FROM support_messages WHERE author_id = ? AND author_role = 'user' AND created_at > UTC_TIMESTAMP() - INTERVAL 1 DAY) AS messages`,
      [userId, userId]);
    return { tickets: Number(r?.tickets) || 0, messages: Number(r?.messages) || 0 };
  },

  async listForUser(userId: number): Promise<Ticket[]> {
    const rows = await query(`${SELECT} WHERE t.user_id = ? ORDER BY t.last_message_at DESC LIMIT 100`, [userId]);
    return rows.map((r) => forUser(toTicket(r, 'user')));
  },

  async listForAdmin(f: { status?: TicketStatus | 'active'; q?: string; limit?: number }): Promise<AdminTicket[]> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (f.status === 'active') where.push("t.status IN ('open','answered')");
    else if (f.status) { where.push('t.status = ?'); params.push(f.status); }
    if (f.q) {
      where.push('(t.subject LIKE ? OR u.username LIKE ? OR u.email LIKE ? OR t.id = ?)');
      const like = `%${f.q.replace(/[%_\\]/g, '\\$&')}%`;
      params.push(like, like, like, Number(f.q.replace(/^#/, '')) || 0);
    }
    const rows = await query(
      `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY t.admin_unread DESC, FIELD(t.status, 'open', 'answered', 'resolved', 'closed'), t.priority = 'high' DESC, t.last_message_at DESC
       LIMIT ?`, [...params, f.limit ?? 300]);
    return rows.map((r) => toTicket(r, 'admin'));
  },

  async summary() {
    const r = await one(
      `SELECT SUM(status = 'open') AS open, SUM(status = 'answered') AS answered, SUM(status = 'resolved') AS resolved,
              SUM(status = 'closed') AS closed, SUM(admin_unread = 1) AS unread FROM support_tickets`);
    return { open: Number(r?.open) || 0, answered: Number(r?.answered) || 0, resolved: Number(r?.resolved) || 0, closed: Number(r?.closed) || 0, unread: Number(r?.unread) || 0 };
  },

  /** One ticket and its thread. `userId` set = only if that user owns it. Marks it read for the viewer. */
  async get(id: number, as: 'user' | 'admin', userId?: number): Promise<(AdminTicket & { messages: Message[] }) | null> {
    const r = await one(`${SELECT} WHERE t.id = ? ${as === 'user' ? 'AND t.user_id = ?' : ''}`, as === 'user' ? [id, userId] : [id]);
    if (!r) return null;
    await exec(`UPDATE support_tickets SET ${as === 'admin' ? 'admin_unread' : 'user_unread'} = 0 WHERE id = ?`, [id]);
    const msgs = await query(
      `SELECT m.id, m.author_role, m.body, m.created_at, u.username FROM support_messages m
       LEFT JOIN users u ON u.id = m.author_id WHERE m.ticket_id = ? ORDER BY m.id`, [id]);
    const t = toTicket({ ...r, [as === 'admin' ? 'admin_unread' : 'user_unread']: 0 }, as);
    return {
      ...t,
      messages: msgs.map((m) => ({
        id: Number(m.id), author_role: m.author_role, body: m.body, created_at: iso(m.created_at)!,
        // Users see one support team, not which admin answered.
        author: m.author_role === 'admin' && as === 'user' ? 'GoalStream Support' : m.username ?? null,
      })),
    };
  },

  async owner(id: number): Promise<{ user_id: number; status: TicketStatus; subject: string } | null> {
    const r = await one('SELECT user_id, status, subject FROM support_tickets WHERE id = ?', [id]);
    return r ? { user_id: Number(r.user_id), status: r.status, subject: r.subject } : null;
  },

  /**
   * Adds a message. A user's message (re)opens the ticket and flags it for
   * admins; an admin's reply marks it answered and flags it for the user.
   */
  async addMessage(id: number, authorId: number, role: 'user' | 'admin', body: string) {
    await transaction(async (conn) => {
      await conn.query('INSERT INTO support_messages (ticket_id, author_id, author_role, body) VALUES (?, ?, ?, ?)', [id, authorId, role, body]);
      await conn.query(
        role === 'user'
          ? "UPDATE support_tickets SET status = 'open', admin_unread = 1, closed_at = NULL, last_message_at = UTC_TIMESTAMP() WHERE id = ?"
          : "UPDATE support_tickets SET status = 'answered', user_unread = 1, closed_at = NULL, last_message_at = UTC_TIMESTAMP() WHERE id = ?",
        [id]);
    });
  },

  async setStatus(id: number, status: TicketStatus) {
    await exec(
      `UPDATE support_tickets SET status = ?, closed_at = ${status === 'closed' || status === 'resolved' ? 'UTC_TIMESTAMP()' : 'NULL'} WHERE id = ?`,
      [status, id]);
  },

  async setPriority(id: number, priority: Priority) {
    await exec('UPDATE support_tickets SET priority = ? WHERE id = ?', [priority, id]);
  },

  async unreadForUser(userId: number): Promise<number> {
    const r = await one('SELECT COUNT(*) AS n FROM support_tickets WHERE user_id = ? AND user_unread = 1', [userId]);
    return Number(r?.n) || 0;
  },
};
