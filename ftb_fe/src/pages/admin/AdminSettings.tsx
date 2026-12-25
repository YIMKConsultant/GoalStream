import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2, Copy, Eye, History, KeyRound, Lock, Megaphone, PlugZap, RotateCcw, ShieldCheck, SlidersHorizontal, Trash2, XCircle,
} from 'lucide-react';
import { api } from '../../lib/client.js';
import { forgetServerKey, receiveSealed, seal } from '../../lib/sealed.js';
import { useToast } from '../../components/Toast.js';
import { Skeleton } from '../../components/Skeleton.js';
import PasswordField from '../../components/PasswordField.js';
import { Badge, Modal, Section, Toggle, timeAgo } from './ui.js';
import type { AdminAdList, AdminPlacement } from '../../lib/adsAdmin.js';
import { useCan, useCanEdit } from '../../lib/permissions.js';
import AdminMaintenance from './AdminMaintenance.js';

interface Setting {
  key: string;
  label: string;
  hint: string;
  secret: boolean;
  value: string;
  is_set: boolean;
  source: 'admin' | 'env' | 'default';
}

interface KeyList {
  current: { last4: string; source: 'admin' | 'env' } | null;
  env: { last4: string } | null;
  history: { id: number; last4: string; first_used: string; retired_at: string }[];
}

interface TestResult { ok: boolean; status: number; message: string; matches: number; pages: number }

/** What a password-confirmed action does once the password is in hand. */
interface PendingAction {
  title: string;
  confirmLabel: string;
  run: (password: string) => Promise<void>;
}

const masked = (last4: string) => `••••${last4}`;

function SourceBadge({ s }: { s: Setting }) {
  if (!s.is_set) return <Badge tone="amber">not set</Badge>;
  if (s.source === 'admin') return <Badge tone="brand">saved here</Badge>;
  if (s.source === 'env') return <Badge>from .env</Badge>;
  return <Badge>default</Badge>;
}

/** Explains a failed test in terms of what to do next. */
function explain(r: TestResult): string {
  if (r.status === 401 || r.status === 403) return 'The provider rejected this key, or this account is not subscribed to the fixtures API.';
  if (r.status === 429) return 'This key has used up its quota for now. It resets on the provider’s schedule — or use a different key.';
  if (r.status === 0) return 'Could not reach the provider from the server.';
  return '';
}

/**
 * Asks for the admin's password before a key is changed. A stolen session
 * token alone is then not enough to swap the key for one an attacker controls.
 */
function ConfirmPassword({ action, onClose }: { action: PendingAction | null; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  useEffect(() => { setPassword(''); }, [action]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!action) return;
    setBusy(true);
    try {
      await action.run(password);
      onClose();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={!!action}
      onClose={onClose}
      title={action?.title ?? ''}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
          <button type="submit" form="confirm-pw" disabled={busy || !password} className="btn-solid">
            {busy ? 'Working…' : action?.confirmLabel}
          </button>
        </>
      }
    >
      <form id="confirm-pw" onSubmit={submit} className="space-y-3">
        <p className="text-sm text-white/55 flex gap-2">
          <Lock size={16} className="shrink-0 mt-0.5 text-brand-400" />
          API keys can only be changed or copied after confirming your password.
        </p>
        <PasswordField value={password} onChange={(e) => setPassword(e.target.value)} label="Your password" autoComplete="current-password" />
      </form>
    </Modal>
  );
}

/** The ad settings, as switches. Stored as ordinary settings (ADS_*), applied on the next request. */
const AD_KEYS = ['ADS_ENABLED', 'ADS_DISABLED_PLACEMENTS', 'ADS_FREE_ROLES', 'ADS_POPUP_EVERY_SECONDS', 'ADS_POPUP_CLOSE_AFTER_SECONDS'];
const AD_ROLES = [
  { id: 'guest', label: 'Guests', hint: 'not signed in' },
  { id: 'user', label: 'Users', hint: 'free accounts' },
  { id: 'superuser', label: 'Superusers', hint: 'paid accounts' },
  { id: 'admin', label: 'Admins', hint: 'see campaigns in Admin → Ads instead' },
];

/** 90 → "1 min 30 s", 600 → "10 min". */
const readableSeconds = (total: number) => {
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = Math.round(total % 60);
  return [h && `${h} h`, m && `${m} min`, s && `${s} s`].filter(Boolean).join(' ') || '0 s';
};

const listOf = (v: string) => v.toLowerCase().split(',').map((x) => x.trim()).filter((x) => x && x !== 'none');

/** A view-only note for a part of the settings page. */
function ViewOnly({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-5 rounded-lg border border-sky-400/25 bg-sky-400/10 px-4 py-2.5 text-xs text-sky-100/85 flex items-center gap-2">
          <Eye size={14} className="shrink-0" /> {children}
        </p>
  );
}

function AdvertisingSettings({ rows, placements, saving, save, readOnly }: {
  rows: Setting[];
  placements: AdminPlacement[];
  saving: boolean;
  save: (values: Record<string, string>, message: string) => Promise<void>;
  /** Neither Ads control nor API settings at edit: the switches are shown, not changeable. */
  readOnly: boolean;
}) {
  const value = (key: string) => rows.find((r) => r.key === key)?.value ?? '';
  const enabled = value('ADS_ENABLED').toLowerCase() !== 'false';
  const off = new Set(listOf(value('ADS_DISABLED_PLACEMENTS')));
  const free = new Set(listOf(value('ADS_FREE_ROLES')));
  const [every, setEvery] = useState(value('ADS_POPUP_EVERY_SECONDS'));
  const [closeAfter, setCloseAfter] = useState(value('ADS_POPUP_CLOSE_AFTER_SECONDS'));
  const popupChanged = every.trim() !== value('ADS_POPUP_EVERY_SECONDS') || closeAfter.trim() !== value('ADS_POPUP_CLOSE_AFTER_SECONDS');
  const savePopup = (e: React.FormEvent) => {
    e.preventDefault();
    void save({ ADS_POPUP_EVERY_SECONDS: every.trim(), ADS_POPUP_CLOSE_AFTER_SECONDS: closeAfter.trim() }, 'Pop-up ad timing saved');
  };

  const setPlacement = (id: string, on: boolean) => {
    const next = new Set(off);
    if (on) next.delete(id); else next.add(id);
    const label = placements.find((p) => p.id === id)?.label ?? id;
    void save({ ADS_DISABLED_PLACEMENTS: [...next].join(',') || 'none' }, `${label}: ads ${on ? 'on' : 'off'}`);
  };
  const setRole = (id: string, adFree: boolean) => {
    const next = new Set(free);
    if (adFree) next.add(id); else next.delete(id);
    void save({ ADS_FREE_ROLES: [...next].join(',') || 'none' }, adFree ? `${id} accounts no longer see ads` : `${id} accounts now see ads`);
  };

  return (
    <Section
      title="Advertising"
      description="FTB's own ads on the website and the app. Changes apply within a minute — no restart, no app update."
      actions={<Link to="/admin/ads" className="btn-ghost text-sm flex items-center gap-1.5"><Megaphone size={15} /> Campaigns</Link>}
    >
      {readOnly && <ViewOnly>View only — changing the advertising switches needs Ads control or API settings at Edit.</ViewOnly>}
      <fieldset disabled={readOnly} className="card p-5 sm:p-6 space-y-6 hover:border-white/5">
        <Toggle
          checked={enabled}
          disabled={saving}
          onChange={(on) => void save({ ADS_ENABLED: on ? 'true' : 'false' }, on ? 'Ads switched on' : 'Ads switched off everywhere')}
          label="Show ads"
          hint={enabled ? 'Running campaigns are shown in the placements switched on below.' : 'Off — no ad is shown anywhere, whatever is scheduled.'}
        />

        <div className={enabled ? '' : 'opacity-50'}>
          <h3 className="text-sm font-semibold text-white/60 mb-2">Placements</h3>
          <div className="grid sm:grid-cols-2 gap-2.5">
            {placements.map((p) => (
              <Toggle
                key={p.id}
                checked={!off.has(p.id)}
                disabled={saving || !enabled}
                onChange={(on) => setPlacement(p.id, on)}
                label={p.label}
                hint={`${p.width}×${p.height} · ${p.where}`}
              />
            ))}
          </div>
        </div>

        <form onSubmit={savePopup} className={enabled ? '' : 'opacity-50'}>
          <h3 className="text-sm font-semibold text-white/60 mb-2">Pop-up ad</h3>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="popup-every" className="label">Show a pop-up every (seconds)</label>
              <input id="popup-every" type="number" min={5} max={86400} step={1} required className="input text-sm w-40"
                value={every} onChange={(e) => setEvery(e.target.value)} />
            </div>
            <div>
              <label htmlFor="popup-close" className="label">Seconds before it can be closed</label>
              <input id="popup-close" type="number" min={0} max={15} step={1} required className="input text-sm w-40"
                value={closeAfter} onChange={(e) => setCloseAfter(e.target.value)} />
            </div>
            {!readOnly && <button type="submit" className="btn-primary text-sm" disabled={saving || !popupChanged}>Save</button>}
          </div>
          <p className="text-xs text-white/35 mt-1.5">
            {every.trim() && Number(every) >= 5 && <>That is {readableSeconds(Number(every))} after the last pop-up was closed. </>}
            Per browser or phone. Never shown over a playing video, and only to viewers who see ads (not the ad-free roles below).
          </p>
        </form>

        <div>
          <h3 className="text-sm font-semibold text-white/60 mb-2">Who never sees ads</h3>
          <div className="grid sm:grid-cols-2 gap-2.5">
            {AD_ROLES.map((r) => (
              <Toggle key={r.id} checked={free.has(r.id)} disabled={saving} onChange={(v) => setRole(r.id, v)} label={`${r.label} are ad-free`} hint={r.hint} />
            ))}
          </div>
        </div>
      </fieldset>
    </Section>
  );
}

export default function AdminSettings() {
  const toast = useToast();
  const can = useCan();
  const canEdit = useCanEdit();
  // API settings sees everything; Ads control alone sees only the advertising switches.
  const full = can('settings');
  const seesAds = can('ads');
  // View only: everything is shown, nothing can be changed (the server refuses it too).
  const editsSettings = canEdit('settings');
  const editsAds = canEdit('settings', 'ads');
  const [rows, setRows] = useState<Setting[] | null>(null);
  const [keys, setKeys] = useState<KeyList | null>(null);
  const [newKey, setNewKey] = useState('');
  const [options, setOptions] = useState<Record<string, string>>({});
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [adPlacements, setAdPlacements] = useState<AdminPlacement[]>([]);

  const adopt = (list: Setting[]) => {
    setRows(list);
    setOptions(Object.fromEntries(list.filter((s) => !s.secret).map((s) => [s.key, s.value])));
  };

  const loadKeys = useCallback(() => api.get<KeyList>('/admin/settings/keys').then(setKeys), []);

  useEffect(() => {
    api.get<Setting[]>('/admin/settings').then(adopt).catch((err) => toast.error(err));
    if (full) loadKeys().catch(() => {});
    if (seesAds) api.get<AdminAdList>('/admin/ads?status=running').then((l) => setAdPlacements(l.placements)).catch(() => {});
  }, [toast, loadKeys, full, seesAds]);

  if (!rows || (full && !keys)) return <Skeleton className="h-72 rounded-xl" />;

  const keyRow = rows.find((s) => s.key === 'RAPIDAPI_KEY')!;
  const optionRows = rows.filter((s) => !s.secret && !AD_KEYS.includes(s.key));

  /**
   * Encrypt, then send. If the server restarted since the page loaded its key
   * pair changed; fetch the new public key and try once more.
   */
  const withSealedKey = async <T,>(plain: string, send: (sealed: string) => Promise<T>): Promise<T> => {
    try {
      return await send(await seal(plain));
    } catch (err: any) {
      if (!/server restarted/i.test(String(err?.message))) throw err;
      forgetServerKey();
      return send(await seal(plain));
    }
  };

  const afterKeyChange = async (list: Setting[], message: string) => {
    adopt(list);
    await loadKeys();
    setResult(null);
    toast.success(message);
  };

  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      const typed = newKey.trim();
      setResult(typed
        ? await withSealedKey(typed, (enc) => api.post<TestResult>('/admin/settings/test', { RAPIDAPI_KEY_enc: enc, RAPIDAPI_HOST: options.RAPIDAPI_HOST }))
        : await api.post<TestResult>('/admin/settings/test', { RAPIDAPI_HOST: options.RAPIDAPI_HOST }));
    } catch (err) {
      toast.error(err);
    } finally {
      setTesting(false);
    }
  };

  const saveKey = (e: React.FormEvent) => {
    e.preventDefault();
    const typed = newKey.trim();
    if (!typed) return;
    setPending({
      title: 'Replace the API key',
      confirmLabel: 'Replace key',
      run: async (password) => {
        const list = await withSealedKey(typed, (enc) => api.put<Setting[]>('/admin/settings', { RAPIDAPI_KEY_enc: enc, password }));
        setNewKey('');
        await afterKeyChange(list, `Key replaced — now using ${masked(typed.slice(-4))}. The previous key is kept under Other keys.`);
      },
    });
  };

  // The key goes from the server, sealed to this page's one-time key, straight
  // into the clipboard — it is never put on screen or in React state.
  const copyKey = () => setPending({
    title: `Copy the key in use (${keyRow.value})`,
    confirmLabel: 'Copy key',
    run: async (password) => {
      const plain = await receiveSealed((spki) => api.post<{ sealed: string }>('/admin/settings/keys/current/reveal', { password, spki }));
      await navigator.clipboard.writeText(plain);
      toast.success('Key copied to the clipboard — paste it somewhere safe.');
    },
  });

  const useEnvKey = () => setPending({
    title: `Switch to the .env key ${masked(keys.env!.last4)}`,
    confirmLabel: 'Switch key',
    run: async (password) => {
      const list = await api.put<Setting[]>('/admin/settings', { RAPIDAPI_KEY: '', password });
      await afterKeyChange(list, 'Now using the key from .env');
    },
  });

  const useHistoryKey = (h: KeyList['history'][number]) => setPending({
    title: `Switch to ${masked(h.last4)}`,
    confirmLabel: 'Switch key',
    run: async (password) => {
      const list = await api.post<Setting[]>(`/admin/settings/keys/${h.id}/activate`, { password });
      await afterKeyChange(list, `Now using ${masked(h.last4)}`);
    },
  });

  const forgetHistoryKey = (h: KeyList['history'][number]) => setPending({
    title: `Delete ${masked(h.last4)} from the history`,
    confirmLabel: 'Delete key',
    run: async (password) => {
      await api.delete(`/admin/settings/keys/${h.id}`, { password });
      await loadKeys();
      toast.success(`${masked(h.last4)} deleted`);
    },
  });

  const saveOptions = async (values: Record<string, string>, message: string) => {
    setSaving(true);
    try {
      adopt(await api.put<Setting[]>('/admin/settings', values));
      toast.success(message);
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };

  if (!full) {
    return <AdvertisingSettings rows={rows} placements={adPlacements} saving={saving} save={saveOptions} readOnly={!editsAds} />;
  }

  const changedOptions = Object.fromEntries(
    optionRows.filter((s) => (options[s.key] ?? '').trim() !== s.value).map((s) => [s.key, (options[s.key] ?? '').trim()]),
  );
  const others = (keys.env ? 1 : 0) + keys.history.length;

  return (
    <div>
      {!editsSettings && (
        <ViewOnly>View only — you can see the API settings but not change them. Changing them needs API settings at Edit.</ViewOnly>
      )}
      <AdminMaintenance readOnly={!editsSettings} />

      <Section
        title="Fixtures API key"
        description="A saved key replaces the one in use straight away — no restart. The key it replaces is kept below so you can switch back."
      >
        <form onSubmit={saveKey} className="card p-5 sm:p-6 space-y-5 hover:border-white/5">
          <div className="flex flex-wrap items-center gap-3">
            <KeyRound size={18} className="text-brand-400" />
            <span className="text-sm text-white/50">In use</span>
            <code className="font-mono text-sm text-white/85">{keyRow.value || '—'}</code>
            <SourceBadge s={keyRow} />
            {keyRow.is_set && editsSettings && (
              <button
                type="button"
                onClick={copyKey}
                title="Copy the key in use to the clipboard"
                className="text-xs font-semibold px-2.5 py-1 rounded-full border border-white/15 text-white/60
                           hover:border-brand-400 hover:text-brand-300 flex items-center gap-1.5 transition-colors"
              >
                <Copy size={13} /> Copy key
              </button>
            )}
          </div>

          {editsSettings && <PasswordField
            name="provider_key"
            label="New key"
            value={newKey}
            onChange={(e) => { setNewKey(e.target.value); setResult(null); }}
            autoComplete="off"
            hint={keyRow.hint}
          />}

          {result && (
            <div className={`rounded-xl border px-4 py-3 text-sm flex gap-3 ${
              result.ok ? 'border-green-500/30 bg-green-500/10 text-green-200' : 'border-red-500/30 bg-red-500/10 text-red-200'}`}>
              {result.ok ? <CheckCircle2 size={18} className="shrink-0 mt-0.5" /> : <XCircle size={18} className="shrink-0 mt-0.5" />}
              <div>
                <p className="font-semibold">
                  {result.ok
                    ? `Works — page 1 returned ${result.matches} fixtures (${result.pages} ${result.pages === 1 ? 'page' : 'pages'} in total).`
                    : `Failed${result.status ? ` (${result.status})` : ''}: ${result.message}`}
                </p>
                {!result.ok && explain(result) && <p className="text-red-200/70 mt-0.5">{explain(result)}</p>}
                <p className="text-xs opacity-60 mt-1">
                  {newKey.trim() ? 'Tested the new key' : 'Tested the key in use'} · the test used one request of that key’s quota.
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 justify-end">
            <p className="mr-auto text-xs text-white/35 flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-green-400" />
              The API key is encrypted for safety.
            </p>
            {editsSettings && <>
              <button type="button" onClick={test} disabled={testing || (!newKey.trim() && !keyRow.is_set)} className="btn-ghost flex items-center gap-2">
                <PlugZap size={16} /> {testing ? 'Testing…' : newKey.trim() ? 'Test new key' : 'Test key in use'}
              </button>
              <button type="submit" disabled={!newKey.trim()} className="btn-solid">Save key</button>
            </>}
          </div>
        </form>

        <div className="card mt-4 hover:border-white/5">
          <h3 className="font-bold text-sm px-5 pt-4 pb-1 flex items-center gap-2">
            <History size={15} className="text-white/40" /> Other keys
          </h3>
          <p className="text-xs text-white/35 px-5 pb-3">
            Switch back to a previous key without re-typing it. Keys are never revealed — not even here.
          </p>
          {others === 0 ? (
            <p className="text-sm text-white/35 px-5 pb-5">No other keys yet. When you replace a key, the old one appears here.</p>
          ) : (
            <ul>
              {keys.env && (
                <li className="flex flex-wrap items-center gap-3 px-5 py-3 border-t border-white/5">
                  <code className="font-mono text-sm text-white/80">{masked(keys.env.last4)}</code>
                  <Badge>from .env</Badge>
                  <span className="text-xs text-white/35">the key in the .env file</span>
                  {editsSettings && (
                    <button type="button" onClick={useEnvKey} className="ml-auto btn-ghost text-sm px-3 py-1.5 flex items-center gap-1.5">
                      <RotateCcw size={14} /> Use this key
                    </button>
                  )}
                </li>
              )}
              {keys.history.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center gap-3 px-5 py-3 border-t border-white/5">
                  <code className="font-mono text-sm text-white/80">{masked(h.last4)}</code>
                  <Badge>previous</Badge>
                  <span className="text-xs text-white/35">replaced {timeAgo(h.retired_at)}</span>
                  {editsSettings && <span className="ml-auto flex gap-1.5">
                    <button type="button" onClick={() => useHistoryKey(h)} className="btn-ghost text-sm px-3 py-1.5 flex items-center gap-1.5">
                      <RotateCcw size={14} /> Use this key
                    </button>
                    <button type="button" onClick={() => forgetHistoryKey(h)} title="Delete from history" aria-label={`Delete ${masked(h.last4)}`}
                      className="p-2 text-white/35 hover:text-red-400 transition-colors">
                      <Trash2 size={16} />
                    </button>
                  </span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Section>

      <Section title="Feed options" description="How often fixtures refresh, and how much of your plan each refresh may use.">
        <form
          onSubmit={(e) => { e.preventDefault(); void saveOptions(changedOptions, 'Feed options saved'); }}
          className="card p-5 sm:p-6 hover:border-white/5"
        >
          <fieldset disabled={!editsSettings} className="space-y-5">
          {optionRows.map((s) => (
            <div key={s.key}>
              <div className="flex items-center gap-2 mb-1.5">
                <label htmlFor={`opt-${s.key}`} className="text-sm font-semibold text-white/60">{s.label}</label>
                <SourceBadge s={s} />
                {s.source === 'admin' && editsSettings && (
                  <button
                    type="button"
                    onClick={() => saveOptions({ [s.key]: '' }, `${s.label} reverted`)}
                    className="ml-auto text-xs text-white/40 hover:text-brand-300 flex items-center gap-1 transition-colors"
                  >
                    <RotateCcw size={12} /> Revert
                  </button>
                )}
              </div>
              <input
                id={`opt-${s.key}`}
                className="input"
                inputMode={/^\d+$/.test(s.value) ? 'numeric' : undefined}
                value={options[s.key] ?? ''}
                onChange={(e) => setOptions((o) => ({ ...o, [s.key]: e.target.value }))}
              />
              <p className="text-xs text-white/30 mt-1.5">{s.hint}</p>
            </div>
          ))}
          {editsSettings && (
            <div className="flex justify-end">
              <button type="submit" disabled={saving || Object.keys(changedOptions).length === 0} className="btn-solid flex items-center gap-2">
                <SlidersHorizontal size={16} /> Save options
              </button>
            </div>
          )}
          </fieldset>
        </form>
      </Section>

      <AdvertisingSettings rows={rows} placements={adPlacements} saving={saving} save={saveOptions} readOnly={!editsAds} />

      <ConfirmPassword action={pending} onClose={() => setPending(null)} />
    </div>
  );
}
