import { Router, type NextFunction, type Request, type Response } from 'express';
import { audit } from '../db/events.js';
import { trustedIp } from '../auth.js';
import { PRIORITIES, STATUSES, tickets, type Priority, type TicketStatus } from '../db/tickets.js';
import { users } from '../db/users.js';
import { notify } from '../mail/mailer.js';
import { ticketReplyMail } from '../mail/templates.js';

/**
 * /api/admin/tickets — Admin → Tickets. Mounted inside adminRouter, so every
 * route already requires an admin.
 *
 *   GET   /?status=&q=        tickets, unread and open first
 *   GET   /summary            counts per status + unread (for the nav badge)
 *   GET   /:id                one ticket with its messages (marks it read)
 *   POST  /:id/messages       { message, status? } — reply; emails the user
 *   PATCH /:id                { status?, priority? }
 */
export const ticketsAdminRouter = Router();

const route = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };

const log = (req: Request, action: string, id: number, details?: unknown) =>
  audit({ id: req.user!.id, username: req.user!.username }, action, { type: 'ticket', id }, details, trustedIp(req));

const MESSAGE_MAX = 5000;

ticketsAdminRouter.get('/', route(async (req, res) => {
  const s = String(req.query.status ?? '');
  const status = s === 'active' || (STATUSES as readonly string[]).includes(s) ? (s as TicketStatus | 'active') : undefined;
  const q = String(req.query.q ?? '').trim().slice(0, 100) || undefined;
  res.json(await tickets.listForAdmin({ status, q }));
}));

ticketsAdminRouter.get('/summary', route(async (_req, res) => {
  res.json(await tickets.summary());
}));

ticketsAdminRouter.get('/:id', route(async (req, res) => {
  const t = await tickets.get(Number(req.params.id) || 0, 'admin');
  if (!t) return res.status(404).json({ detail: 'Ticket not found' });
  res.json(t);
}));

ticketsAdminRouter.post('/:id/messages', route(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const owner = await tickets.owner(id);
  if (!owner) return res.status(404).json({ detail: 'Ticket not found' });
  const message = typeof req.body?.message === 'string' ? req.body.message.replace(/\r\n/g, '\n').trim() : '';
  if (!message) return res.status(422).json({ detail: 'Write a reply first' });
  if (message.length > MESSAGE_MAX) return res.status(422).json({ detail: `Replies can be up to ${MESSAGE_MAX} characters` });

  await tickets.addMessage(id, req.user!.id, 'admin', message);
  // "Reply and resolve" in one step.
  const then = req.body?.status;
  if (then === 'resolved' || then === 'closed') await tickets.setStatus(id, then);

  const user = await users.get(owner.user_id);
  if (user) notify(ticketReplyMail(user.email, user.username, id, owner.subject, message));
  await log(req, 'ticket.reply', id, { status: then ?? 'answered', length: message.length });
  res.json(await tickets.get(id, 'admin'));
}));

ticketsAdminRouter.patch('/:id', route(async (req, res) => {
  const id = Number(req.params.id) || 0;
  if (!(await tickets.owner(id))) return res.status(404).json({ detail: 'Ticket not found' });
  const { status, priority } = req.body ?? {};
  if (status !== undefined && !(STATUSES as readonly string[]).includes(status)) return res.status(422).json({ detail: 'Unknown status' });
  if (priority !== undefined && !(PRIORITIES as readonly string[]).includes(priority)) return res.status(422).json({ detail: 'Unknown priority' });
  if (status === undefined && priority === undefined) return res.status(422).json({ detail: 'Nothing to change' });
  if (status) await tickets.setStatus(id, status as TicketStatus);
  if (priority) await tickets.setPriority(id, priority as Priority);
  await log(req, 'ticket.update', id, { status, priority });
  res.json(await tickets.get(id, 'admin'));
}));
