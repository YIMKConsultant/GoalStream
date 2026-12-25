import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Inbox, LifeBuoy, MessageSquare, Search, Send, Smartphone, Monitor } from 'lucide-react';
import { useToast } from '../../components/Toast.js';
import { Skeleton } from '../../components/Skeleton.js';
import { Badge, EmptyState, Modal, Section, Stat, timeAgo, useReadOnly } from './ui.js';
import {
  CATEGORY_LABEL, MESSAGE_MAX, STATUS_TONE,
  adminReply, adminTicket, adminTicketSummary, adminTickets, adminUpdateTicket,
  type AdminTicket, type AdminTicketThread, type TicketPriority, type TicketStatus,
} from '../../lib/support.js';

/**
 * Admin → Tickets: requests sent from the contact form on users' profile
 * pages. Each is a conversation; a reply emails the user and marks the ticket
 * "answered" until they write back.
 */

type Filter = 'active' | TicketStatus | '';
const FILTERS: [Filter, string][] = [['active', 'Active'], ['open', 'Open'], ['answered', 'Answered'], ['resolved', 'Resolved'], ['closed', 'Closed'], ['', 'All']];
const ADMIN_STATUS: Record<TicketStatus, string> = { open: 'Open', answered: 'Answered', resolved: 'Resolved', closed: 'Closed' };
const PRIORITY_TONE: Record<TicketPriority, 'neutral' | 'amber' | 'red'> = { low: 'neutral', normal: 'neutral', high: 'red' };

type Summary = { open: number; answered: number; resolved: number; closed: number; unread: number };

const stamp = (iso: string) => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function TicketModal({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const readOnly = useReadOnly();
  const [t, setT] = useState<AdminTicketThread | null>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    adminTicket(id).then((x) => { setT(x); onChanged(); }).catch((err) => { toast.error(err); onClose(); });
  }, [id, toast, onClose, onChanged]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [t?.messages.length]);

  const run = async (fn: () => Promise<AdminTicketThread>, done: string) => {
    setBusy(true);
    try { setT(await fn()); toast.success(done); onChanged(); } catch (err) { toast.error(err); } finally { setBusy(false); }
  };
  const send = (then?: 'resolved') => {
    if (!reply.trim()) return;
    void run(() => adminReply(id, reply.trim(), then), then ? 'Reply sent and ticket resolved' : 'Reply sent — the user was emailed').then(() => setReply(''));
  };

  if (!t) {
    return <Modal open onClose={onClose} title="Loading ticket…"><Skeleton className="h-48 rounded-xl" /></Modal>;
  }

  return (
    <Modal open onClose={onClose} title={`#${t.id} · ${t.subject}`}
      footer={readOnly ? undefined : <>
        <button onClick={() => send('resolved')} disabled={busy || !reply.trim()} className="btn-ghost text-sm px-4 py-2 flex items-center gap-1.5 disabled:opacity-40">
          <CheckCircle2 size={15} /> Send &amp; resolve
        </button>
        <button onClick={() => send()} disabled={busy || !reply.trim()} className="btn-solid text-sm px-4 py-2 flex items-center gap-1.5 disabled:opacity-40">
          <Send size={15} /> Send reply
        </button>
      </>}>
      <div className="space-y-4">
        <div className="rounded-lg bg-white/[0.03] p-3 text-sm flex flex-wrap items-center gap-x-4 gap-y-1">
          {t.user ? (
            <span><b>{t.user.username}</b> <span className="text-white/45">{t.user.email}</span> <Badge>{t.user.role}</Badge></span>
          ) : <span className="text-white/40">Deleted account</span>}
          <span className="text-white/40 text-xs flex items-center gap-1">{t.client === 'mobile' ? <Smartphone size={13} /> : <Monitor size={13} />} {t.client ?? 'web'}</span>
          <span className="text-white/40 text-xs">{CATEGORY_LABEL[t.category]} · opened {stamp(t.created_at)}</span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs text-white/45">Status
            <select className="input w-full mt-1 text-sm" value={t.status} disabled={busy || readOnly}
              onChange={(e) => void run(() => adminUpdateTicket(id, { status: e.target.value as TicketStatus }), 'Status changed')}>
              {(Object.keys(ADMIN_STATUS) as TicketStatus[]).map((s) => <option key={s} value={s}>{ADMIN_STATUS[s]}</option>)}
            </select>
          </label>
          <label className="text-xs text-white/45">Priority
            <select className="input w-full mt-1 text-sm" value={t.priority} disabled={busy || readOnly}
              onChange={(e) => void run(() => adminUpdateTicket(id, { priority: e.target.value as TicketPriority }), 'Priority changed')}>
              <option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option>
            </select>
          </label>
        </div>

        <div className="space-y-3 max-h-[45dvh] overflow-y-auto pr-1">
          {t.messages.map((m) => {
            const admin = m.author_role === 'admin';
            return (
              <div key={m.id} className={`flex ${admin ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-2xl px-4 py-3 ${admin ? 'bg-brand-400/12 ring-1 ring-brand-400/25 rounded-br-md' : 'bg-white/[0.05] ring-1 ring-white/10 rounded-bl-md'}`}>
                  <p className="text-[11px] font-semibold text-white/45 mb-1">{m.author ?? (admin ? 'Admin' : 'User')}{admin ? ' (support)' : ''} · {stamp(m.created_at)}</p>
                  <p className="text-sm text-white/85 whitespace-pre-wrap break-words">{m.body}</p>
                </div>
              </div>
            );
          })}
          <div ref={end} />
        </div>

        {readOnly ? (
          <p className="text-xs text-white/40">View only — answering and changing tickets needs Support tickets at Edit.</p>
        ) : (
          <div>
            <textarea className="input w-full min-h-[110px] resize-y" value={reply} maxLength={MESSAGE_MAX}
              onChange={(e) => setReply(e.target.value)} placeholder="Write a reply — the user sees it on their profile and gets it by email." />
            <p className="text-[11px] text-white/35 mt-1 text-right">{reply.length}/{MESSAGE_MAX}</p>
          </div>
        )}
      </div>
    </Modal>
  );
}

export default function AdminTickets() {
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>('active');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [list, setList] = useState<AdminTicket[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  const load = useCallback(() => {
    adminTickets(filter, query).then(setList).catch((err) => toast.error(err));
    adminTicketSummary().then(setSummary).catch(() => {});
  }, [filter, query, toast]);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  // Search as you type, without a request per keystroke.
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const close = useCallback(() => setOpen(null), []);
  const count = (f: Filter) => !summary ? null
    : f === 'active' ? summary.open + summary.answered
    : f === '' ? summary.open + summary.answered + summary.resolved + summary.closed
    : summary[f];

  return (
    <Section title="Tickets" description="Messages from the contact form on users' profile pages.">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Stat icon={Inbox} label="Unread" value={summary?.unread ?? '–'} tone={summary?.unread ? 'warn' : undefined} hint="New messages from users" />
        <Stat icon={LifeBuoy} label="Open" value={summary?.open ?? '–'} hint="Waiting for an answer" />
        <Stat icon={MessageSquare} label="Answered" value={summary?.answered ?? '–'} hint="Waiting for the user" />
        <Stat icon={CheckCircle2} label="Resolved" value={summary ? summary.resolved + summary.closed : '–'} hint="Resolved or closed" />
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        {FILTERS.map(([f, label]) => (
          <button key={label} onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${filter === f ? 'bg-brand-400/15 text-brand-300 ring-1 ring-brand-400/40' : 'text-white/50 hover:bg-white/5'}`}>
            {label} {count(f) !== null && <span className="text-white/35">{count(f)}</span>}
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-64">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Subject, user, email or #id" className="input text-sm w-full pl-9" />
        </div>
      </div>

      {!list ? <Skeleton className="h-64 rounded-xl" /> : !list.length ? (
        <EmptyState icon={Inbox} title="No tickets">{filter === 'active' ? 'Nothing is waiting — every request is answered.' : 'Nothing matches this filter.'}</EmptyState>
      ) : (
        <div className="card divide-y divide-white/5 hover:border-white/5">
          {list.map((t) => (
            <button key={t.id} onClick={() => setOpen(t.id)} className="w-full text-left flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 hover:bg-white/[0.03]">
              {t.unread ? <span className="w-2 h-2 rounded-full bg-brand-400 shrink-0" aria-label="Unread" /> : <span className="w-2 shrink-0" />}
              <div className="min-w-0 flex-1 basis-64">
                <p className={`text-sm truncate ${t.unread ? 'font-bold' : 'font-semibold text-white/80'}`}>
                  <span className="text-white/35 font-mono font-normal">#{t.id}</span> {t.subject}
                </p>
                <p className="text-xs text-white/40 truncate">{t.preview}</p>
              </div>
              <div className="text-xs text-white/50 basis-40 min-w-0 truncate">
                {t.user ? <><b className="text-white/70">{t.user.username}</b> · {CATEGORY_LABEL[t.category]}</> : 'Deleted account'}
              </div>
              <span className="text-xs text-white/35 w-20 text-right">{timeAgo(t.last_message_at)}</span>
              {t.priority !== 'normal' && <Badge tone={PRIORITY_TONE[t.priority]}>{t.priority}</Badge>}
              <Badge tone={STATUS_TONE[t.status] === 'amber' ? 'amber' : STATUS_TONE[t.status]}>{ADMIN_STATUS[t.status]}</Badge>
            </button>
          ))}
        </div>
      )}

      {open && <TicketModal id={open} onClose={close} onChanged={load} />}
    </Section>
  );
}
