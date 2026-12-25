import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound, Lock, LogOut, Monitor, Pencil, Search, ShieldCheck, Smartphone, Trash2, UserPlus, Users } from 'lucide-react';
import { api } from '../../lib/client.js';
import { useAuth } from '../../context/AuthContext.js';
import { useToast } from '../../components/Toast.js';
import { TableSkeleton } from '../../components/Skeleton.js';
import PasswordField from '../../components/PasswordField.js';
import { ROLE_LABEL, type AdminUser, type Role } from '../../types.js';
import {
  ALL_PERMISSIONS, FULL_ACCESS, PERMISSIONS, VIEW_ALL, accessBody, accessOf, levelsOf, sameAccess, useCan, useCanEdit,
  type Access, type Level, type Permission,
} from '../../lib/permissions.js';
import { Badge, EmptyState, Modal, Section, timeAgo } from './ui.js';
import LimitInput, { describeLimit } from './LimitInput.js';

/**
 * Admin → Users. Two lists:
 *   Users   user (free) and superuser (paid) accounts — needs User control
 *   Admins  admin accounts and what each may do — managed with Access control
 * Either section at view lists and opens accounts; changing them needs edit.
 * Each admin gets None / View / Edit per console section (lib/permissions.ts).
 * The server enforces the same rules; here they only decide what is editable.
 */

type RoleLimits = { guest: number; user: number; superuser: number };
type Tab = 'users' | 'admins';

const ROLE_TONE: Record<Role, 'neutral' | 'brand' | 'green'> = { user: 'neutral', superuser: 'brand', admin: 'green' };
const ROLE_HELP: Record<Role, string> = {
  user: 'Free account — the User daily limit',
  superuser: 'Paid account — the Superuser daily limit',
  admin: 'Runs the system — unlimited; the console sections are chosen below',
};

function RoleSelect({ value, onChange, disabled, id, allowAdmin }: {
  value: Role; onChange: (r: Role) => void; disabled?: boolean; id?: string; allowAdmin: boolean;
}) {
  return (
    <select id={id} className="input w-auto py-1.5 text-sm" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as Role)}>
      <option value="user">User</option>
      <option value="superuser">Superuser</option>
      {(allowAdmin || value === 'admin') && <option value="admin">Admin</option>}
    </select>
  );
}

function ClientIcon({ client }: { client?: 'web' | 'mobile' | null }) {
  if (client === 'mobile') return <Smartphone size={12} className="inline text-brand-300" aria-label="app" />;
  if (client === 'web') return <Monitor size={12} className="inline text-white/40" aria-label="website" />;
  return null;
}

/** An admin's access as small chips — "view" marked; "Full access" when they have everything. */
function PermissionChips({ access }: { access: Access }) {
  if (sameAccess(access, FULL_ACCESS)) return <Badge tone="green">Full access</Badge>;
  const have = ALL_PERMISSIONS.filter((p) => access[p]);
  if (!have.length) return <span className="text-xs text-white/35">Overview only</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {have.map((p) => (
        <Badge key={p} tone={access[p] === 'view' ? 'neutral' : p === 'access' ? 'amber' : 'brand'}>
          {PERMISSIONS[p].label}{access[p] === 'view' ? ' · view' : ''}
        </Badge>
      ))}
    </div>
  );
}

const LEVEL_LABEL: Record<Level | 'none', string> = { none: 'None', view: 'View only', edit: 'Edit' };

/**
 * None / View only / Edit for each console section. `lockAccess`: you are
 * editing yourself, so your own Access control stays at edit.
 */
function PermissionEditor({ value, onChange, disabled, lockAccess = false }: {
  value: Access; onChange: (v: Access) => void; disabled?: boolean; lockAccess?: boolean;
}) {
  const set = (p: Permission, level: Level | 'none') => {
    const next = { ...value };
    if (level === 'none') delete next[p]; else next[p] = level;
    onChange(next);
  };
  const preset = (a: Access) => onChange(lockAccess ? { ...a, access: 'edit' } : { ...a });
  const presets: [string, Access][] = [['Full access', FULL_ACCESS], ['View everything', VIEW_ALL], ['None', {}]];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-2">
        <span className="label mb-0 flex-1">What this admin can do</span>
        {presets.map(([label, a]) => (
          <button key={label} type="button" disabled={disabled} onClick={() => preset(a)}
            className="text-xs text-brand-300 hover:underline disabled:opacity-40">{label}</button>
        ))}
      </div>
      <div className="space-y-1.5">
        {ALL_PERMISSIONS.map((p) => {
          const current: Level | 'none' = value[p] ?? 'none';
          const locked = lockAccess && p === 'access';
          const options: (Level | 'none')[] = ['none', ...levelsOf(p)];
          return (
            <div key={p} className={`flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border p-2.5 text-sm transition-colors ${
              current === 'edit' ? (p === 'access' ? 'border-amber-400/40 bg-amber-400/5' : 'border-brand-400/40 bg-brand-400/5')
                : current === 'view' ? 'border-white/20 bg-white/[0.03]' : 'border-white/10'}`}>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-white/90">{PERMISSIONS[p].label}</span>
                <span className="block text-[11px] text-white/45">{locked ? "You can't lower your own Access control." : PERMISSIONS[p].hint}</span>
              </span>
              <div role="radiogroup" aria-label={`${PERMISSIONS[p].label} access`} className="flex shrink-0 rounded-lg bg-white/5 p-0.5">
                {options.map((level) => (
                  <button key={level} type="button" role="radio" aria-checked={current === level}
                    disabled={disabled || locked} onClick={() => set(p, level)}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors disabled:cursor-not-allowed ${
                      current === level
                        ? level === 'none' ? 'bg-white/15 text-white' : level === 'view' ? 'bg-sky-400/20 text-sky-200' : 'bg-brand-400/25 text-brand-200'
                        : 'text-white/50 hover:text-white disabled:hover:text-white/50'}`}>
                    {LEVEL_LABEL[level]}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-white/35 mt-2">
        Every admin sees the Overview. <b className="text-white/50">View only</b> opens a section without changing anything in it.
        Access control at Edit lets an admin change these for others — give it only to people you trust fully.
      </p>
    </div>
  );
}

// ── New account ─────────────────────────────────────────────────────────────

function NewUserModal({ open, asAdmin, limits, onClose, onCreated }: {
  open: boolean;
  /** Opened from the Admins tab: the new account is an admin. */
  asAdmin: boolean;
  limits: RoleLimits | null;
  onClose: () => void;
  onCreated: (u: AdminUser) => void;
}) {
  const canEdit = useCanEdit();
  const blank = () => ({
    username: '', email: '', password: '', role: (asAdmin ? 'admin' : 'user') as Role,
    daily_watch_limit: null as number | null, notes: '', permissions: {} as Access,
  });
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const set = <K extends keyof ReturnType<typeof blank>>(k: K, v: ReturnType<typeof blank>[K]) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => { if (open) setForm(blank()); }, [open, asAdmin]);   // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { permissions, ...rest } = form;
      const created = await api.post<AdminUser>('/admin/users', form.role === 'admin' ? { ...rest, permissions: accessBody(permissions) } : rest);
      onCreated(created);
      toast.success(`${created.username} created — share the password with them privately`);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={form.role === 'admin' ? 'New admin' : 'New user'}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
          <button type="submit" form="new-user" disabled={busy} className="btn-solid">{busy ? 'Creating…' : 'Create'}</button>
        </>
      }
    >
      <form id="new-user" onSubmit={submit} className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="nu-username" className="label">Username</label>
            <input id="nu-username" className="input" value={form.username} required minLength={3} maxLength={50}
              autoCapitalize="none" spellCheck={false} onChange={(e) => set('username', e.target.value)} />
          </div>
          <div>
            <label htmlFor="nu-email" className="label">Email</label>
            <input id="nu-email" className="input" type="email" value={form.email} required
              autoCapitalize="none" spellCheck={false} onChange={(e) => set('email', e.target.value)} />
          </div>
        </div>
        <PasswordField value={form.password} onChange={(e) => set('password', e.target.value)}
          autoComplete="new-password" minLength={8} strength hint="At least 8 characters." />
        <div>
          <label htmlFor="nu-role" className="label">Role</label>
          <RoleSelect id="nu-role" value={form.role} onChange={(r) => set('role', r)} allowAdmin={canEdit('access')} />
          <p className="text-xs text-white/40 mt-1.5">{ROLE_HELP[form.role]}</p>
        </div>
        {form.role === 'admin' ? (
          <PermissionEditor value={form.permissions} onChange={(v) => set('permissions', v)} />
        ) : (
          <div>
            <label className="label">Daily watch limit</label>
            <LimitInput value={form.daily_watch_limit} onChange={(v) => set('daily_watch_limit', v)} allowDefault
              roleDefault={limits?.[form.role as 'user' | 'superuser']} />
          </div>
        )}
        <div>
          <label htmlFor="nu-notes" className="label">Notes (only admins see these)</label>
          <input id="nu-notes" className="input" maxLength={500} value={form.notes} placeholder="e.g. paid until 2026-12-31"
            onChange={(e) => set('notes', e.target.value)} />
        </div>
      </form>
    </Modal>
  );
}

// ── Edit / details ──────────────────────────────────────────────────────────

interface UserDetail {
  user: AdminUser;
  can_manage: boolean;
  can_grant_admin: boolean;
  quota: { limit: number; used: number; remaining: number | null; resets_at: string };
  sessions: { id: string; client: 'web' | 'mobile'; user_agent: string | null; ip: string | null; country: string | null; created_at: string; last_used_at: string }[];
  auth_history: { event: string; client: string | null; ip: string | null; created_at: string }[];
  watch: {
    today: { match_id: string; match_label: string | null; league: string | null; client: string; at: string }[];
    last30: { sessions: number; minutes: number };
    recent: { match_label: string | null; league: string | null; client: string; started_at: string; minutes: number }[];
  };
  favorites: number;
}

interface EditForm {
  role: Role; status: 'active' | 'disabled'; email: string; daily_watch_limit: number | null; notes: string; password: string;
  permissions: Access;
}

function EditUserModal({ userId, me, limits, onClose, onSaved, onDeleted }: {
  userId: number | null;
  me: number | undefined;
  limits: RoleLimits | null;
  onClose: () => void;
  onSaved: (u: AdminUser) => void;
  onDeleted: (id: number) => void;
}) {
  const toast = useToast();
  const [detail, setDetail] = useState<UserDetail | null>(null);
  const [form, setForm] = useState<EditForm | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (userId === null) return;
    api.get<UserDetail>(`/admin/users/${userId}`)
      .then((d) => {
        setDetail(d);
        setForm({
          role: d.user.role, status: d.user.status, email: d.user.email, daily_watch_limit: d.user.daily_watch_limit,
          notes: d.user.notes ?? '', password: '', permissions: accessOf(d.user),
        });
      })
      .catch((err) => { toast.error(err); onClose(); });
  }, [userId, toast, onClose]);

  useEffect(() => { setDetail(null); setForm(null); load(); }, [load]);

  if (userId === null) return null;
  const self = userId === me;
  const u = detail?.user;
  const readOnly = !detail?.can_manage;
  const grants = !!detail?.can_grant_admin;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form || !u || readOnly) return;
    const changes: Record<string, unknown> = {};
    if (form.role !== u.role) changes.role = form.role;
    if (form.status !== u.status) changes.status = form.status;
    if (form.email.trim().toLowerCase() !== u.email) changes.email = form.email;
    if (form.daily_watch_limit !== u.daily_watch_limit) changes.daily_watch_limit = form.daily_watch_limit;
    if ((form.notes || null) !== (u.notes || null)) changes.notes = form.notes;
    if (form.password) changes.password = form.password;
    if (form.role === 'admin' && grants && (!sameAccess(form.permissions, accessOf(u)) || form.role !== u.role)) {
      changes.permissions = accessBody(form.permissions);
    }
    if (!Object.keys(changes).length) { onClose(); return; }
    setBusy(true);
    try {
      const updated = await api.patch<AdminUser>(`/admin/users/${u.id}`, changes);
      onSaved(updated);
      toast.success(`${u.username} updated`);
      onClose();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  const signOutEverywhere = async () => {
    if (!u) return;
    try {
      const r = await api.post<{ ended: number }>(`/admin/users/${u.id}/sessions/revoke`);
      toast.success(`Signed ${u.username} out of ${r.ended} ${r.ended === 1 ? 'device' : 'devices'}`);
      load();
    } catch (err) { toast.error(err); }
  };

  const remove = async () => {
    if (!u || !window.confirm(`Delete ${u.username}? Their favourites and sessions are deleted too. This cannot be undone.`)) return;
    try {
      await api.delete(`/admin/users/${u.id}`);
      toast.success(`${u.username} deleted`);
      onDeleted(u.id);
      onClose();
    } catch (err) { toast.error(err); }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={u ? `${u.username}${self ? ' (you)' : ''}` : 'Loading…'}
      footer={
        readOnly ? (
          <button type="button" onClick={onClose} className="btn-ghost">Close</button>
        ) : (
          <>
            {!self && u && <button type="button" onClick={remove} className="btn-ghost text-red-300 mr-auto flex items-center gap-1.5"><Trash2 size={15} /> Delete</button>}
            <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
            <button type="submit" form="edit-user" disabled={busy || !form} className="btn-solid">{busy ? 'Saving…' : 'Save'}</button>
          </>
        )
      }
    >
      {!detail || !form || !u ? <TableSkeleton rows={4} cols={2} /> : (
        <div className="space-y-6">
          {readOnly && (
            <p className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200/90 flex items-center gap-2">
              <Lock size={14} /> {u.role === 'admin' ? 'Changing admin accounts needs Access control at Edit.' : 'Changing accounts needs User control at Edit.'} You can view this account only.
            </p>
          )}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-white/5 p-3">
              <p className="text-xl font-black tabular-nums">{detail.quota.limit === -1 ? '∞' : `${detail.quota.used}/${detail.quota.limit}`}</p>
              <p className="text-[11px] text-white/40">watched today</p>
            </div>
            <div className="rounded-lg bg-white/5 p-3">
              <p className="text-xl font-black tabular-nums">{detail.watch.last30.minutes}</p>
              <p className="text-[11px] text-white/40">minutes, 30 days</p>
            </div>
            <div className="rounded-lg bg-white/5 p-3">
              <p className="text-xl font-black tabular-nums">{detail.favorites}</p>
              <p className="text-[11px] text-white/40">favourites</p>
            </div>
          </div>

          <form id="edit-user" onSubmit={save} className="space-y-4">
            <fieldset disabled={readOnly} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="eu-role" className="label">Role</label>
                  <RoleSelect id="eu-role" value={form.role} disabled={self || readOnly} allowAdmin={grants}
                    onChange={(r) => setForm({ ...form, role: r, permissions: r === 'admin' ? form.permissions : {} })} />
                  <p className="text-xs text-white/40 mt-1.5">{self ? "You can't change your own role." : ROLE_HELP[form.role]}</p>
                </div>
                <div>
                  <label htmlFor="eu-status" className="label">Status</label>
                  <select id="eu-status" className="input w-auto py-1.5 text-sm" value={form.status} disabled={self || readOnly}
                    onChange={(e) => setForm({ ...form, status: e.target.value as 'active' | 'disabled' })}>
                    <option value="active">Active</option>
                    <option value="disabled">Disabled (can't sign in)</option>
                  </select>
                </div>
              </div>
              {form.role === 'admin' ? (
                grants ? (
                  <PermissionEditor value={form.permissions} onChange={(v) => setForm({ ...form, permissions: v })}
                    lockAccess={self && accessOf(u).access === 'edit'} />
                ) : (
                  <div><span className="label">Access</span><PermissionChips access={form.permissions} /></div>
                )
              ) : (
                <div>
                  <label className="label">Daily watch limit</label>
                  <LimitInput value={form.daily_watch_limit} onChange={(v) => setForm({ ...form, daily_watch_limit: v })} allowDefault
                    roleDefault={limits?.[form.role as 'user' | 'superuser']} />
                  <p className="text-xs text-white/40 mt-1.5">A personal limit overrides the role's limit for this account only.</p>
                </div>
              )}
              <div>
                <label htmlFor="eu-email" className="label">Email</label>
                <input id="eu-email" type="email" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              <div>
                <label htmlFor="eu-notes" className="label">Notes (only admins see these)</label>
                <input id="eu-notes" className="input" maxLength={500} value={form.notes} placeholder="e.g. paid until 2026-12-31"
                  onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </div>
              {!readOnly && (
                <PasswordField value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} label="Set a new password (optional)"
                  autoComplete="new-password" minLength={form.password ? 8 : undefined} required={false} strength={!!form.password}
                  hint="Leave empty to keep the current password. Changing it signs them out everywhere." />
              )}
            </fieldset>
          </form>

          <div>
            <div className="flex items-center gap-2 mb-2">
              <h4 className="font-bold text-sm flex-1">Signed in on {detail.sessions.length} {detail.sessions.length === 1 ? 'device' : 'devices'}</h4>
              {detail.sessions.length > 0 && !readOnly && (
                <button type="button" onClick={signOutEverywhere} className="text-xs text-red-300 hover:underline flex items-center gap-1"><LogOut size={13} /> Sign out everywhere</button>
              )}
            </div>
            <ul className="space-y-1 text-xs text-white/55">
              {detail.sessions.map((s) => (
                <li key={s.id} className="flex items-center gap-2">
                  <ClientIcon client={s.client} /> <span className="truncate flex-1">{s.user_agent || s.client}</span>
                  <span className="font-mono text-white/35">{s.ip}</span> <span className="text-white/35">{timeAgo(s.last_used_at)}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className="font-bold text-sm mb-2">Watched today</h4>
            {detail.watch.today.length === 0 ? <p className="text-xs text-white/35">Nothing yet.</p> : (
              <ul className="space-y-1 text-xs text-white/55">
                {detail.watch.today.map((w) => (
                  <li key={w.match_id} className="flex gap-2"><ClientIcon client={w.client as 'web'} /> <span className="flex-1 truncate">{w.match_label ?? w.match_id}</span><span className="text-white/35">{timeAgo(w.at)}</span></li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h4 className="font-bold text-sm mb-2">Security history</h4>
            <ul className="space-y-1 text-xs text-white/55">
              {detail.auth_history.slice(0, 12).map((h, i) => (
                <li key={i} className="flex gap-2">
                  <span className={`w-28 shrink-0 ${h.event.includes('fail') || h.event.includes('lock') ? 'text-red-300' : ''}`}>{h.event.replace(/_/g, ' ')}</span>
                  <span className="flex-1 font-mono text-white/35 truncate">{h.ip}</span>
                  <span className="text-white/35">{timeAgo(h.created_at)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────

export default function AdminUsers() {
  const { user: me, refreshUser } = useAuth();
  const can = useCan();
  const canEdit = useCanEdit();
  const toast = useToast();
  const [all, setAll] = useState<AdminUser[]>([]);
  const [limits, setLimits] = useState<RoleLimits | null>(null);
  // Admins with only Access control start on the Admins tab.
  const [tab, setTab] = useState<Tab>(can('users') ? 'users' : 'admins');
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  // Stable, so the edit dialog does not reload (and drop unsaved edits) when the list re-renders.
  const closeEdit = useCallback(() => setEditing(null), []);

  const load = useCallback(() => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    api.get<AdminUser[]>(`/admin/users?${params}`)
      .then(setAll)
      .catch((err) => toast.error(err))
      .finally(() => setLoading(false));
  }, [q, toast]);

  useEffect(() => {
    api.get<{ role: keyof RoleLimits; daily_limit: number }[]>('/admin/limits')
      .then((rows) => setLimits(Object.fromEntries(rows.map((r) => [r.role, r.daily_limit])) as RoleLimits))
      .catch(() => {});
  }, []);

  // Debounced so typing a search does not fire a request per keystroke.
  useEffect(() => {
    const id = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(id);
  }, [load, q]);

  const admins = useMemo(() => all.filter((u) => u.role === 'admin'), [all]);
  const accounts = useMemo(() => all.filter((u) => u.role !== 'admin' && (!role || u.role === role)), [all, role]);
  const list = tab === 'admins' ? admins : accounts;
  const mayManage = (u: AdminUser) => (u.role === 'admin' ? canEdit('access') : canEdit('users'));

  const patch = async (u: AdminUser, changes: Record<string, unknown>, message: string) => {
    try {
      const updated = await api.patch<AdminUser>(`/admin/users/${u.id}`, changes);
      setAll((l) => l.map((x) => (x.id === u.id ? updated : x)));
      toast.success(message);
      if (u.id === me?.id) void refreshUser();
    } catch (err) {
      toast.error(err);
    }
  };

  const limitOf = (u: AdminUser) =>
    u.role === 'admin' ? 'Unlimited' : describeLimit(u.daily_watch_limit, limits?.[u.role as 'user' | 'superuser']);

  const mayAdd = tab === 'admins' ? canEdit('access') : canEdit('users');

  return (
    <Section
      title="Users"
      description="Accounts and admins. Superuser = paid plan. Admins only see the console sections they are given."
      actions={mayAdd ? (
        <button onClick={() => setAdding(true)} className="btn-solid text-sm px-3.5 py-2 flex items-center gap-1.5">
          <UserPlus size={15} /> {tab === 'admins' ? 'Add admin' : 'Add user'}
        </button>
      ) : undefined}
    >
      <nav className="flex gap-1.5 mb-4">
        {([['users', 'Users', Users, accounts.length], ['admins', 'Admins', ShieldCheck, admins.length]] as const).map(([t, label, Icon, n]) => (
          <button key={t} onClick={() => setTab(t)}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === t ? 'bg-brand-400/15 text-brand-300 ring-1 ring-brand-400/40' : 'text-white/55 hover:text-white hover:bg-white/5'}`}>
            <Icon size={15} /> {label} {!loading && <span className="text-white/35">{n}</span>}
          </button>
        ))}
      </nav>

      <div className="flex flex-wrap gap-2 mb-4">
        <div className="relative w-full sm:w-80">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search username or email…" aria-label="Search users"
            className="input pl-9 pr-3 py-2 text-sm" />
        </div>
        {tab === 'users' && (
          <select value={role} onChange={(e) => setRole(e.target.value)} className="input w-auto py-2 text-sm" aria-label="Filter by role">
            <option value="">Users and superusers</option>
            <option value="user">Users (free)</option>
            <option value="superuser">Superusers (paid)</option>
          </select>
        )}
        {can('limits') && tab === 'users' && <Link to="/admin/limits" className="btn-ghost text-sm px-3.5 py-2 ml-auto">Role limits</Link>}
      </div>

      {tab === 'admins' && !canEdit('access') && (
        <p className="mb-4 rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2.5 text-xs text-white/50 flex items-center gap-2">
          <KeyRound size={14} /> You can see who the admins are and what they can do. Changing them needs Access control at Edit.
        </p>
      )}
      {tab === 'users' && !canEdit('users') && (
        <p className="mb-4 rounded-lg border border-white/10 bg-white/[0.03] px-4 py-2.5 text-xs text-white/50 flex items-center gap-2">
          <Lock size={14} /> {can('users') ? 'View only — you can open accounts but not change them.' : "You can see the accounts. Changing them needs User control."}
        </p>
      )}

      {loading ? <TableSkeleton rows={6} cols={5} /> : list.length === 0 ? (
        <EmptyState icon={tab === 'admins' ? ShieldCheck : Users} title={q || role ? 'No accounts match' : tab === 'admins' ? 'No admins' : 'No users yet'}>
          {q || role ? 'Try a different search.' : tab === 'users' ? 'People appear here when they sign up on the website or in the app.' : ''}
        </EmptyState>
      ) : (
        <div className="card overflow-x-auto hover:border-white/5">
          <table className="w-full text-sm min-w-[900px]">
            <thead className="text-white/40 text-xs uppercase tracking-wide">
              <tr className="border-b border-white/10">
                <th className="text-left font-semibold px-4 py-3">{tab === 'admins' ? 'Admin' : 'User'}</th>
                <th className="text-left font-semibold px-4 py-3">{tab === 'admins' ? 'Access' : 'Role'}</th>
                {tab === 'users' && <th className="text-left font-semibold px-4 py-3">Daily limit</th>}
                <th className="text-left font-semibold px-4 py-3">Status</th>
                <th className="text-left font-semibold px-4 py-3">Last seen</th>
                <th className="text-left font-semibold px-4 py-3">Joined</th>
                <th className="text-right font-semibold px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.map((u) => {
                const self = u.id === me?.id;
                const manage = mayManage(u);
                return (
                  <tr key={u.id} className="border-b border-white/5 last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-semibold flex items-center gap-2">
                        {u.username} {self && <span className="text-[11px] text-white/35 font-normal">(you)</span>}
                      </p>
                      <p className="text-xs text-white/40 truncate max-w-[240px]">{u.email}</p>
                      {u.notes && <p className="text-[11px] text-amber-200/60 truncate max-w-[240px]">{u.notes}</p>}
                    </td>
                    <td className="px-4 py-3 max-w-[360px]">
                      {tab === 'admins' ? <PermissionChips access={accessOf(u)} /> : self || !manage ? (
                        <Badge tone={ROLE_TONE[u.role]}>{ROLE_LABEL[u.role]}</Badge>
                      ) : (
                        <RoleSelect value={u.role} allowAdmin={canEdit('access')}
                          onChange={(r) => patch(u, { role: r }, r === 'admin'
                            ? `${u.username} is now an admin — open them on the Admins tab to choose what they can do`
                            : `${u.username} is now ${ROLE_LABEL[r]}`)} />
                      )}
                    </td>
                    {tab === 'users' && <td className="px-4 py-3 text-xs text-white/60">{limitOf(u)}</td>}
                    <td className="px-4 py-3">
                      <button
                        onClick={() => patch(u, { status: u.status === 'active' ? 'disabled' : 'active' }, `${u.username} ${u.status === 'active' ? 'disabled' : 'enabled'}`)}
                        disabled={self || !manage}
                        title={self ? "You can't disable your own account" : !manage ? 'You can view this account only' : u.status === 'active' ? 'Disable this account' : 'Enable this account'}
                        className={`text-xs font-bold px-2.5 py-1 rounded-full disabled:cursor-not-allowed ${
                          u.status === 'active' ? 'bg-green-500/15 text-green-300' : 'bg-red-500/15 text-red-300'}`}
                      >
                        {u.status}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-white/50 text-xs"><ClientIcon client={u.last_client} /> {timeAgo(u.last_seen_at)}</td>
                    <td className="px-4 py-3 text-white/50 text-xs">{new Date(u.created_at).toLocaleDateString()}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button onClick={() => setEditing(u.id)} title={manage ? 'Details and edit' : 'Details'} aria-label={`Open ${u.username}`}
                          className="p-2 text-white/35 hover:text-brand-300 transition-colors">
                          {manage ? <Pencil size={16} /> : <Lock size={16} />}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <NewUserModal
        open={adding}
        asAdmin={tab === 'admins'}
        limits={limits}
        onClose={() => setAdding(false)}
        onCreated={(u) => { setAll((l) => [u, ...l]); setAdding(false); }}
      />
      <EditUserModal
        userId={editing}
        me={me?.id}
        limits={limits}
        onClose={closeEdit}
        onSaved={(u) => { setAll((l) => l.map((x) => (x.id === u.id ? u : x))); if (u.id === me?.id) void refreshUser(); }}
        onDeleted={(id) => setAll((l) => l.filter((x) => x.id !== id))}
      />
    </Section>
  );
}
