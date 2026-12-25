/**
 * Support tickets — the contact form on the profile page and Admin → Tickets.
 * Server side: ftb_be/server/routes/me.ts (users) and routes/tickets.ts (admins).
 */

import { api } from './client.js';

export type TicketCategory = 'general' | 'account' | 'streaming' | 'scores' | 'billing' | 'bug' | 'other';
export type TicketStatus = 'open' | 'answered' | 'resolved' | 'closed';
export type TicketPriority = 'low' | 'normal' | 'high';

export interface Ticket {
  id: number;
  subject: string;
  category: TicketCategory;
  status: TicketStatus;
  priority: TicketPriority;
  client: 'web' | 'mobile' | null;
  /** Something new from the other side since this viewer last opened it. */
  unread: boolean;
  created_at: string;
  updated_at: string;
  last_message_at: string;
  closed_at: string | null;
  message_count: number;
  preview: string;
}

export interface TicketMessage {
  id: number;
  author_role: 'user' | 'admin';
  author: string | null;
  body: string;
  created_at: string;
}

export interface TicketThread extends Ticket { messages: TicketMessage[] }

export interface AdminTicket extends Ticket {
  user: { id: number; username: string; email: string; role: string } | null;
}
export interface AdminTicketThread extends AdminTicket { messages: TicketMessage[] }

export const CATEGORY_LABEL: Record<TicketCategory, string> = {
  general: 'General question', account: 'My account', streaming: 'Streams & playback', scores: 'Scores & match data',
  billing: 'Plans & billing', bug: 'Something is broken', other: 'Other',
};

/** Status as the user reads it. */
export const STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Waiting for support', answered: 'Replied', resolved: 'Resolved', closed: 'Closed',
};

export const STATUS_TONE: Record<TicketStatus, 'amber' | 'brand' | 'green' | 'neutral'> = {
  open: 'amber', answered: 'brand', resolved: 'green', closed: 'neutral',
};

export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 5000;
export const SUBJECT_MAX = 150;

// ── Users ───────────────────────────────────────────────────────────────────

export const myTickets = () => api.get<Ticket[]>('/me/tickets');
export const myTicket = (id: number) => api.get<TicketThread>(`/me/tickets/${id}`);
export const myUnread = () => api.get<{ unread: number }>('/me/tickets/unread');
export const openTicket = (t: { subject: string; category: TicketCategory; message: string }) => api.post<TicketThread>('/me/tickets', t);
export const replyTicket = (id: number, message: string) => api.post<TicketThread>(`/me/tickets/${id}/messages`, { message });
export const closeTicket = (id: number) => api.post<TicketThread>(`/me/tickets/${id}/close`);

// ── Admins ──────────────────────────────────────────────────────────────────

export const adminTickets = (status: string, q: string) =>
  api.get<AdminTicket[]>(`/admin/tickets?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`);
export const adminTicket = (id: number) => api.get<AdminTicketThread>(`/admin/tickets/${id}`);
export const adminTicketSummary = () =>
  api.get<{ open: number; answered: number; resolved: number; closed: number; unread: number }>('/admin/tickets/summary');
export const adminReply = (id: number, message: string, status?: 'resolved' | 'closed') =>
  api.post<AdminTicketThread>(`/admin/tickets/${id}/messages`, { message, status });
export const adminUpdateTicket = (id: number, patch: { status?: TicketStatus; priority?: TicketPriority }) =>
  api.patch<AdminTicketThread>(`/admin/tickets/${id}`, patch);
