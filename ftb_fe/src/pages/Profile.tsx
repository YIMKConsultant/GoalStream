import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, CalendarDays, CheckCircle2, Clock, KeyRound, LifeBuoy, Laptop, LogOut, Mail, MessageSquare, Monitor, Send,
  Pencil, ShieldCheck, Smartphone, Trash2, Tv, X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.js';
import { useWatch } from '../context/WatchContext.js';
import { useToast } from '../components/Toast.js';
import PasswordField from '../components/PasswordField.js';
import OtpInput from '../components/auth/OtpInput.js';
import { Skeleton } from '../components/Skeleton.js';
import { api } from '../lib/client.js';
import { quotaText, untilReset } from '../lib/watch.js';
import { ROLE_LABEL } from '../types.js';
import {
  CATEGORY_LABEL, MESSAGE_MAX, MESSAGE_MIN, STATUS_LABEL, STATUS_TONE, SUBJECT_MAX,
  closeTicket, myTicket, myTickets, openTicket, replyTicket,
  type Ticket, type TicketCategory, type TicketThread,
} from '../lib/support.js';
import { usePageSeo } from '../lib/seo.js';
import DeleteAccount from '../components/DeleteAccount.js';

/**
 * /profile — the signed-in user's own page: account details, today's watch
 * allowance, password, signed-in devices, and the contact form with their
 * support requests (each one is a conversation with the admins).
 * ?ticket=<id> opens that conversation (the link in reply emails).
 */

const TONE = {
  amber: 'bg-amber-400/15 text-amber-300 ring-amber-400/30',
  brand: 'bg-brand-400/15 text-brand-300 ring-brand-400/30',
  green: 'bg-green-500/15 text-green-400 ring-green-500/30',
  neutral: 'bg-white/8 text-white/60 ring-white/10',
};
const Pill = ({ tone, children }: { tone: keyof typeof TONE; children: React.ReactNode }) => (
  <span className={`pill ${TONE[tone]}`}>{children}</span>
);

const date = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const dateTime = (iso: string | null | undefined) =>
  (iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

function Card({ icon: Icon, title, description, children, id }: {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  title: string;
  description?: string;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <section id={id} className="card p-5 sm:p-6 hover:border-white/5 scroll-mt-20">
      <div className="flex items-start gap-3 mb-5">
        <span className="w-9 h-9 rounded-lg bg-brand-400/12 ring-1 ring-brand-400/25 flex items-center justify-center text-brand-300 shrink-0">
          <Icon size={18} />
        </span>
        <div className="min-w-0">
          <h2 className="font-bold text-lg leading-tight">{title}</h2>
          {description && <p className="text-sm text-white/60 mt-0.5">{description}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

// ── Account ─────────────────────────────────────────────────────────────────

/** Rename: letters, numbers, dot, dash and underscore — the same rule as sign-up. */
function UsernameEditor({ current, onDone }: { current: string; onDone: () => void }) {
  const toast = useToast();
  const { refreshUser } = useAuth();
  const [value, setValue] = useState(current);
  const [busy, setBusy] = useState(false);
  const trimmed = value.trim();
  const problem = trimmed.length < 3 || trimmed.length > 50 ? '3–50 characters'
    : !/^[A-Za-z0-9_.-]+$/.test(trimmed) ? 'Letters, numbers, dot, dash and underscore only' : '';

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problem || trimmed === current) { onDone(); return; }
    setBusy(true);
    try {
      await api.patch('/me/profile', { username: trimmed });
      await refreshUser();
      toast.success(`Your username is now ${trimmed}`);
      onDone();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="mt-1 space-y-2">
      <input className="input w-full max-w-xs" value={value} autoFocus maxLength={50} autoCapitalize="none" spellCheck={false}
        aria-label="New username" onChange={(e) => setValue(e.target.value)} />
      {problem && trimmed !== current && <p className="text-xs text-amber-300">{problem}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !!problem} className="btn-solid text-sm px-3.5 py-1.5 disabled:opacity-40">{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={onDone} className="btn-ghost text-sm px-3.5 py-1.5">Cancel</button>
      </div>
    </form>
  );
}

/**
 * Change email in two steps: the new address and your password, then the
 * 6-digit code we send to the new address. Your old address is told once it
 * has changed.
 */
function EmailEditor({ current, onDone }: { current: string; onDone: () => void }) {
  const toast = useToast();
  const { refreshUser } = useAuth();
  const [step, setStep] = useState<'form' | 'code'>('form');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const send = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ email: string; resend_after: number }>('/me/email/start', { email: email.trim(), password });
      setEmail(r.email);
      setStep('code');
      setCode('');
      setResendIn(r.resend_after ?? 30);
      toast.success(`Code sent to ${r.email}`);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value = code) => {
    if (value.length !== 6) return;
    setBusy(true);
    try {
      await api.post('/me/email/verify', { email, code: value });
      await refreshUser();
      toast.success(`Your email is now ${email}`);
      onDone();
    } catch (err) {
      toast.error(err);
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  if (step === 'code') {
    return (
      <div className="mt-1 space-y-3 max-w-sm">
        <p className="text-sm text-white/60">Enter the 6-digit code we sent to <b className="text-white/85">{email}</b>.</p>
        <OtpInput value={code} onChange={setCode} onComplete={(v) => void verify(v)} disabled={busy} />
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void verify()} disabled={busy || code.length !== 6} className="btn-solid text-sm px-3.5 py-1.5 disabled:opacity-40">
            {busy ? 'Checking…' : 'Confirm'}
          </button>
          <button type="button" onClick={() => void send()} disabled={busy || resendIn > 0} className="btn-ghost text-sm px-3.5 py-1.5 disabled:opacity-40">
            {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
          </button>
          <button type="button" onClick={onDone} className="btn-ghost text-sm px-3.5 py-1.5">Cancel</button>
        </div>
      </div>
    );
  }

  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && email.trim().toLowerCase() !== current.toLowerCase();
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (valid && password) void send(); }} className="mt-1 space-y-2 max-w-sm">
      <input className="input w-full" type="email" value={email} autoFocus autoCapitalize="none" spellCheck={false}
        placeholder="New email address" aria-label="New email address" onChange={(e) => setEmail(e.target.value)} />
      <PasswordField label="Your password" name="current_password_email" value={password} onChange={(e) => setPassword(e.target.value)}
        hint="To confirm it's you. We'll send a code to the new address." />
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !valid || !password} className="btn-solid text-sm px-3.5 py-1.5 disabled:opacity-40">{busy ? 'Sending…' : 'Send code'}</button>
        <button type="button" onClick={onDone} className="btn-ghost text-sm px-3.5 py-1.5">Cancel</button>
      </div>
    </form>
  );
}

function AccountCard() {
  const { user } = useAuth();
  const { quota } = useWatch();
  const [editing, setEditing] = useState<'username' | 'email' | null>(null);
  if (!user) return null;

  const edit = (what: 'username' | 'email') => (
    <button onClick={() => setEditing(what)} className="text-xs font-semibold text-brand-300 hover:underline inline-flex items-center gap-1 ml-2">
      <Pencil size={12} /> {what === 'email' ? 'Change' : 'Edit'}
    </button>
  );

  const rows: [React.ComponentType<{ size?: number }>, string, React.ReactNode][] = [
    [CalendarDays, 'Member since', date(user.created_at)],
    [Clock, 'Last sign-in', dateTime(user.last_login_at)],
    [Tv, 'Today', quota ? <>{quotaText(quota)}{quota.limit > 0 && <span className="text-white/55"> · resets {untilReset(quota.resets_at)}</span>}</> : '—'],
  ];
  return (
    <section className="card p-5 sm:p-6 hover:border-white/5">
      <div className="flex items-start gap-4">
        <span className="w-16 h-16 rounded-2xl bg-brand-400/15 ring-1 ring-brand-400/30 flex items-center justify-center text-2xl font-black text-brand-300 uppercase shrink-0">
          {user.username.slice(0, 1)}
        </span>
        <div className="min-w-0 flex-1">
          {editing === 'username' ? (
            <UsernameEditor current={user.username} onDone={() => setEditing(null)} />
          ) : (
            <h1 className="text-2xl font-extrabold break-all">{user.username}{edit('username')}</h1>
          )}
          <div className="flex flex-wrap gap-2 mt-1.5">
            <Pill tone={user.role === 'user' ? 'neutral' : 'brand'}>{ROLE_LABEL[user.role]} plan</Pill>
            {user.status !== 'active' && <Pill tone="amber">Disabled</Pill>}
          </div>
        </div>
      </div>

      <div className="mt-6 flex items-start gap-2.5 text-sm">
        <span className="text-white/55 mt-0.5"><Mail size={15} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-white/60">Email</p>
          {editing === 'email' ? (
            <EmailEditor current={user.email} onDone={() => setEditing(null)} />
          ) : (
            <p className="font-semibold text-white/85 break-all">{user.email}{edit('email')}</p>
          )}
        </div>
      </div>

      <dl className="grid sm:grid-cols-3 gap-x-6 gap-y-3 mt-4 text-sm">
        {rows.map(([Icon, label, value]) => (
          <div key={label} className="flex items-start gap-2.5 min-w-0">
            <span className="text-white/55 mt-0.5"><Icon size={15} /></span>
            <div className="min-w-0">
              <dt className="text-xs text-white/60">{label}</dt>
              <dd className="font-semibold text-white/85 break-words">{value}</dd>
            </div>
          </div>
        ))}
      </dl>
    </section>
  );
}

// ── Support ─────────────────────────────────────────────────────────────────

function ContactForm({ onCreated }: { onCreated: (t: TicketThread) => void }) {
  const toast = useToast();
  const [category, setCategory] = useState<TicketCategory>('general');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const tooShort = message.trim().length < MESSAGE_MIN;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || tooShort || subject.trim().length < 3) return;
    setBusy(true);
    try {
      const t = await openTicket({ subject: subject.trim(), category, message: message.trim() });
      setSubject(''); setMessage(''); setCategory('general');
      toast.success(`Sent — request #${t.id}. We'll reply here and by email.`);
      onCreated(t);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid sm:grid-cols-[200px_1fr] gap-3">
        <label className="block">
          <span className="block text-xs font-semibold text-white/50 mb-1.5">Topic</span>
          <select className="input w-full" value={category} onChange={(e) => setCategory(e.target.value as TicketCategory)}>
            {(Object.keys(CATEGORY_LABEL) as TicketCategory[]).map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="block text-xs font-semibold text-white/50 mb-1.5">Subject</span>
          <input className="input w-full" value={subject} maxLength={SUBJECT_MAX} required minLength={3}
            onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Stream keeps buffering" />
        </label>
      </div>
      <label className="block">
        <span className="block text-xs font-semibold text-white/50 mb-1.5">Message</span>
        <textarea className="input w-full min-h-[130px] resize-y" value={message} maxLength={MESSAGE_MAX} required
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Tell us what happened — which match, which device, and what you saw." />
      </label>
      <div className="flex items-center justify-between gap-3">
        <span className={`text-xs ${message.length > MESSAGE_MAX - 200 ? 'text-amber-300' : 'text-white/55'}`}>
          {message.length}/{MESSAGE_MAX}
        </span>
        <button type="submit" disabled={busy || tooShort || subject.trim().length < 3}
          className="btn-solid text-sm px-5 py-2.5 flex items-center gap-2 disabled:opacity-40">
          <Send size={15} /> {busy ? 'Sending…' : 'Send message'}
        </button>
      </div>
    </form>
  );
}

function Thread({ id, onBack, onChanged }: { id: number; onBack: () => void; onChanged: (t: Ticket) => void }) {
  const toast = useToast();
  const [t, setT] = useState<TicketThread | null>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    myTicket(id).then((x) => { if (alive) { setT(x); onChanged(x); } }).catch((err) => { toast.error(err); onBack(); });
    return () => { alive = false; };
  }, [id, toast, onBack, onChanged]);

  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [t?.messages.length]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reply.trim().length < MESSAGE_MIN) return;
    setBusy(true);
    try {
      const x = await replyTicket(id, reply.trim());
      setT(x); onChanged(x); setReply('');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  const close = async () => {
    setBusy(true);
    try {
      const x = await closeTicket(id);
      setT(x); onChanged(x);
      toast.success('Request closed — reply any time to reopen it');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  if (!t) return <Skeleton className="h-48 rounded-xl" />;
  const done = t.status === 'closed' || t.status === 'resolved';
  return (
    <div>
      <div className="flex items-start gap-3 mb-4">
        <button onClick={onBack} className="p-1.5 -ml-1.5 text-white/60 hover:text-white" aria-label="Back to my requests"><ArrowLeft size={18} /></button>
        <div className="min-w-0 flex-1">
          <p className="font-bold truncate">{t.subject}</p>
          <p className="text-xs text-white/60">#{t.id} · {CATEGORY_LABEL[t.category]} · opened {dateTime(t.created_at)}</p>
        </div>
        <Pill tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Pill>
      </div>

      <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
        {t.messages.map((m) => {
          const mine = m.author_role === 'user';
          return (
            <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-4 py-3 ${mine ? 'bg-brand-400/12 ring-1 ring-brand-400/25 rounded-br-md' : 'bg-white/[0.05] ring-1 ring-white/10 rounded-bl-md'}`}>
                <p className="text-[11px] font-semibold text-white/60 mb-1">{mine ? 'You' : m.author ?? 'Support'} · {dateTime(m.created_at)}</p>
                <p className="text-sm text-white/85 whitespace-pre-wrap break-words">{m.body}</p>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>

      <form onSubmit={send} className="mt-4 space-y-2">
        <textarea className="input w-full min-h-[90px] resize-y" value={reply} maxLength={MESSAGE_MAX}
          onChange={(e) => setReply(e.target.value)} placeholder={done ? 'Write to reopen this request…' : 'Write a reply…'} />
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!done && (
            <button type="button" onClick={close} disabled={busy} className="btn-ghost text-sm px-4 py-2 flex items-center gap-1.5">
              <CheckCircle2 size={15} /> My issue is solved
            </button>
          )}
          <button type="submit" disabled={busy || reply.trim().length < MESSAGE_MIN} className="btn-solid text-sm px-4 py-2 flex items-center gap-1.5 disabled:opacity-40">
            <Send size={15} /> {done ? 'Reopen & send' : 'Send'}
          </button>
        </div>
      </form>
    </div>
  );
}

function SupportCard() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [list, setList] = useState<Ticket[] | null>(null);
  const openId = Number(params.get('ticket')) || null;

  useEffect(() => { myTickets().then(setList).catch((err) => { toast.error(err); setList([]); }); }, [toast]);

  const show = useCallback((id: number | null) => {
    setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('ticket', String(id)); else n.delete('ticket'); return n; }, { replace: true });
  }, [setParams]);
  const back = useCallback(() => show(null), [show]);
  const changed = useCallback((t: Ticket) => {
    setList((cur) => {
      const rest = (cur ?? []).filter((x) => x.id !== t.id);
      return [{ ...t, unread: false }, ...rest];
    });
  }, []);

  // Deep link from an email: scroll the conversation into view.
  useEffect(() => {
    if (openId) document.getElementById('support')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [openId]);

  return (
    <Card id="support" icon={LifeBuoy} title="Contact support"
      description="Questions, problems with a stream, or account help — we answer here and by email.">
      {openId ? (
        <Thread id={openId} onBack={back} onChanged={changed} />
      ) : (
        <>
          <ContactForm onCreated={(t) => { changed(t); show(t.id); }} />
          <div className="mt-7">
            <h3 className="text-sm font-bold text-white/70 mb-3 flex items-center gap-2"><MessageSquare size={15} /> My requests</h3>
            {!list ? <Skeleton className="h-20 rounded-xl" /> : !list.length ? (
              <p className="text-sm text-white/55">No requests yet.</p>
            ) : (
              <ul className="divide-y divide-white/5 rounded-xl border border-white/8">
                {list.map((t) => (
                  <li key={t.id}>
                    <button onClick={() => show(t.id)} className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-white/[0.03]">
                      {t.unread ? <span className="w-2 h-2 rounded-full bg-brand-400 shrink-0" aria-label="New reply" /> : <span className="w-2 shrink-0" />}
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm truncate ${t.unread ? 'font-bold' : 'font-semibold text-white/80'}`}>{t.subject}</p>
                        <p className="text-xs text-white/55 truncate">#{t.id} · {dateTime(t.last_message_at)} · {t.preview}</p>
                      </div>
                      <Pill tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Pill>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

// ── Security ────────────────────────────────────────────────────────────────

function PasswordCard() {
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const mismatch = confirm.length > 0 && confirm !== next;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next.length < 8 || next !== confirm) return;
    setBusy(true);
    try {
      await api.post('/auth/change-password', { current_password: current, new_password: next });
      setCurrent(''); setNext(''); setConfirm('');
      toast.success('Password changed — your other devices were signed out');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card icon={KeyRound} title="Password" description="Changing it signs you out on your other devices.">
      <form onSubmit={submit} className="space-y-3 max-w-md">
        <PasswordField label="Current password" name="current_password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        <PasswordField label="New password" name="new_password" autoComplete="new-password" minLength={8} strength
          value={next} onChange={(e) => setNext(e.target.value)} hint="At least 8 characters" />
        <PasswordField label="Repeat new password" name="confirm_password" autoComplete="new-password" minLength={8}
          value={confirm} onChange={(e) => setConfirm(e.target.value)} hint={mismatch ? "Passwords don't match" : ''} />
        <button type="submit" disabled={busy || !current || next.length < 8 || next !== confirm}
          className="btn-solid text-sm px-5 py-2.5 disabled:opacity-40">{busy ? 'Saving…' : 'Change password'}</button>
      </form>
    </Card>
  );
}

interface Session { id: string; client: 'web' | 'mobile'; user_agent: string | null; country: string | null; created_at: string; last_used_at: string; current: boolean }

function deviceName(ua: string | null, client: Session['client']): string {
  if (client === 'mobile') return 'GoalStream app';
  if (!ua) return 'Browser';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

function SessionsCard() {
  const toast = useToast();
  const [list, setList] = useState<Session[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { api.get<Session[]>('/auth/sessions').then(setList).catch((err) => toast.error(err)); }, [toast]);
  useEffect(load, [load]);

  const revoke = async (id: string) => {
    setBusy(true);
    try { await api.delete(`/auth/sessions/${id}`); toast.success('Device signed out'); load(); } catch (err) { toast.error(err); } finally { setBusy(false); }
  };
  const revokeOthers = async () => {
    setBusy(true);
    try { await api.post('/auth/logout-all'); toast.success('Signed out on every other device'); load(); } catch (err) { toast.error(err); } finally { setBusy(false); }
  };
  const others = (list ?? []).filter((s) => !s.current).length;

  return (
    <Card icon={ShieldCheck} title="Signed-in devices" description="Where your account is signed in right now.">
      {!list ? <Skeleton className="h-24 rounded-xl" /> : (
        <>
          <ul className="space-y-2">
            {list.map((s) => (
              <li key={s.id} className="flex items-center gap-3 rounded-xl border border-white/8 px-4 py-3">
                <span className="text-white/60">{s.client === 'mobile' ? <Smartphone size={18} /> : /Android|iPhone|iPad/.test(s.user_agent ?? '') ? <Smartphone size={18} /> : s.user_agent ? <Laptop size={18} /> : <Monitor size={18} />}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate">{deviceName(s.user_agent, s.client)} {s.current && <span className="text-green-400 text-xs font-bold ml-1">· This device</span>}</p>
                  <p className="text-xs text-white/55 truncate">Active {dateTime(s.last_used_at)}{s.country ? ` · ${s.country}` : ''} · since {date(s.created_at)}</p>
                </div>
                {!s.current && (
                  <button onClick={() => void revoke(s.id)} disabled={busy} className="p-1.5 text-white/60 hover:text-red-300" aria-label="Sign this device out" title="Sign out">
                    <X size={17} />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {others > 0 && (
            <button onClick={() => void revokeOthers()} disabled={busy} className="btn-ghost text-sm px-4 py-2 mt-4 flex items-center gap-1.5">
              <LogOut size={15} /> Sign out on all other devices
            </button>
          )}
        </>
      )}
    </Card>
  );
}

// ── Delete account ──────────────────────────────────────────────────────────

function DeleteCard({ username, isAdmin }: { username: string; isAdmin: boolean }) {
  return (
    <Card id="delete" icon={Trash2} title="Delete account"
      description="Removes your account, favourites, support conversations and every signed-in device, for good.">
      {isAdmin
        ? <p className="text-sm text-white/60">Admin accounts are removed by another admin in the console.</p>
        : <DeleteAccount username={username} />}
      <p className="text-xs text-white/50 mt-3">What is kept and for how long: <a href="/delete-account" className="underline underline-offset-2">goalstream.pro/delete-account</a>.</p>
    </Card>
  );
}

export default function Profile() {
  usePageSeo('/profile');
  const { user } = useAuth();
  const [params] = useSearchParams();
  if (!user) return <Navigate to="/login" replace state={{ from: `/profile${params.toString() ? `?${params}` : ''}` }} />;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      <AccountCard />
      <SupportCard />
      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <PasswordCard />
        <SessionsCard />
      </div>
      <DeleteCard username={user.username} isAdmin={user.role === 'admin'} />
    </div>
  );
}
