import React, { useEffect, useState } from 'react';
import { Crown, Globe, Info, ShieldCheck, Users } from 'lucide-react';
import { api } from '../../lib/client.js';
import { useToast } from '../../components/Toast.js';
import { Skeleton } from '../../components/Skeleton.js';
import { Section, timeAgo, useReadOnly } from './ui.js';
import LimitInput, { describeLimit } from './LimitInput.js';

type LimitRole = 'guest' | 'user' | 'superuser';
interface LimitRow { role: LimitRole; daily_limit: number; updated_at: string | null; updated_by: string | null }

const ROLES: { role: LimitRole; title: string; icon: typeof Users; help: string }[] = [
  { role: 'guest', title: 'Guests', icon: Globe, help: 'No account. Counted per IP address, so new tabs or another browser on the same connection share the same allowance.' },
  { role: 'user', title: 'Users', icon: Users, help: 'Free accounts. Counted per account, across the website and the app.' },
  { role: 'superuser', title: 'Superusers', icon: Crown, help: 'Paid accounts. Counted per account, across the website and the app.' },
];

/**
 * Daily watch limits per role. A limit counts different matches opened per
 * day; reopening one already opened today is free. The day resets at
 * midnight in the server's DAILY_RESET_TIMEZONE.
 */
export default function AdminLimits() {
  const toast = useToast();
  const readOnly = useReadOnly();
  const [rows, setRows] = useState<LimitRow[] | null>(null);
  const [draft, setDraft] = useState<Record<LimitRole, number> | null>(null);
  const [busy, setBusy] = useState(false);

  const adopt = (list: LimitRow[]) => {
    setRows(list);
    setDraft(Object.fromEntries(list.map((r) => [r.role, r.daily_limit])) as Record<LimitRole, number>);
  };

  useEffect(() => { api.get<LimitRow[]>('/admin/limits').then(adopt).catch((err) => toast.error(err)); }, [toast]);

  const dirty = !!rows && !!draft && rows.some((r) => draft[r.role] !== r.daily_limit);

  const save = async () => {
    if (!draft || !rows) return;
    const changes = Object.fromEntries(rows.filter((r) => draft[r.role] !== r.daily_limit).map((r) => [r.role, draft[r.role]]));
    setBusy(true);
    try {
      adopt(await api.put<LimitRow[]>('/admin/limits', changes));
      toast.success('Limits saved — they apply immediately, on the website and in the app');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="Daily watch limits"
      description="How many different matches each kind of viewer can open per day."
      actions={readOnly ? undefined : (
        <button onClick={save} disabled={!dirty || busy} className="btn-solid text-sm px-4 py-2 disabled:opacity-40">
          {busy ? 'Saving…' : 'Save limits'}
        </button>
      )}
    >
      {!rows || !draft ? (
        <div className="grid md:grid-cols-3 gap-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-44 rounded-xl" />)}</div>
      ) : (
        <>
          <fieldset disabled={readOnly} className="grid md:grid-cols-3 gap-4">
            {ROLES.map(({ role, title, icon: Icon, help }) => {
              const row = rows.find((r) => r.role === role)!;
              return (
                <div key={role} className="card p-5 hover:border-white/5">
                  <div className="flex items-center gap-2 mb-1">
                    <Icon size={18} className="text-brand-300" />
                    <h3 className="font-bold">{title}</h3>
                  </div>
                  <p className="text-2xl font-black mb-3">{describeLimit(draft[role])}</p>
                  <LimitInput value={draft[role]} onChange={(v) => setDraft({ ...draft, [role]: v ?? 0 })} />
                  <p className="text-xs text-white/40 mt-3">{help}</p>
                  {row.updated_by && <p className="text-[11px] text-white/30 mt-2">Changed by {row.updated_by} {timeAgo(row.updated_at)}</p>}
                </div>
              );
            })}
          </fieldset>

          <div className="card p-5 mt-4 hover:border-white/5 flex gap-3">
            <ShieldCheck size={18} className="text-green-400 shrink-0 mt-0.5" />
            <p className="text-sm text-white/60"><b className="text-white/80">Admins</b> are always unlimited.</p>
          </div>

          <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-white/55 flex gap-3">
            <Info size={17} className="shrink-0 mt-0.5 text-brand-300" />
            <div className="space-y-1">
              <p>A viewer who reaches the limit sees <b>“Daily limit reached”</b> when pressing play; the server refuses before asking the provider, so it costs you nothing.</p>
              <p><b>Blocked</b> = can't watch at all (guests are asked to sign up). Reopening a match already opened today is free.</p>
              <p>To give one person a different allowance (e.g. a trial or a paid extra), open them in <b>Users</b> and set a personal limit.</p>
            </div>
          </div>
        </>
      )}
    </Section>
  );
}
