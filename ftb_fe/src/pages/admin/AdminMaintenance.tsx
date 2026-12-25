import React, { useEffect, useState } from 'react';
import { Eye, Power, Wrench } from 'lucide-react';
import { api } from '../../lib/client.js';
import { useToast } from '../../components/Toast.js';
import { Skeleton } from '../../components/Skeleton.js';
import MaintenancePage from '../../components/MaintenancePage.js';
import { returnTime } from '../../lib/maintenance.js';
import { Badge, Modal, Section, Toggle, timeAgo } from './ui.js';

/**
 * Settings → Maintenance mode. One switch for the website, the app and the
 * API (server/maintenance.ts). Switching on asks first; switching off is
 * immediate. Every change is in Activity → Admin log.
 */

interface State {
  enabled: boolean;
  message: string;
  default_message: string;
  message_max: number;
  ends_at: string | null;
  updated_at: string | null;
  updated_by: string | null;
}

/** ISO → the value a datetime-local input shows, in this browser's time zone. */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

/** `readOnly`: API settings at view only — shows the state, changes nothing. */
export default function AdminMaintenance({ readOnly = false }: { readOnly?: boolean }) {
  const toast = useToast();
  const [state, setState] = useState<State | null>(null);
  const [message, setMessage] = useState('');
  const [endsLocal, setEndsLocal] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState(false);

  const adopt = (s: State) => {
    setState(s);
    setMessage(s.message);
    setEndsLocal(toLocalInput(s.ends_at));
  };

  useEffect(() => {
    api.get<State>('/admin/maintenance').then(adopt).catch((err) => toast.error(err));
  }, [toast]);

  if (!state) return <Section title="Maintenance mode"><Skeleton className="h-40 rounded-xl" /></Section>;

  const draft = { message: message.trim() || state.default_message, ends_at: fromLocalInput(endsLocal) };
  const changed = message.trim() !== state.message || fromLocalInput(endsLocal) !== state.ends_at;
  const endsInPast = Boolean(endsLocal) && new Date(endsLocal).getTime() <= Date.now();

  const save = async (enabled: boolean, done: string) => {
    setBusy(true);
    try {
      adopt(await api.put<State>('/admin/maintenance', {
        enabled,
        message: message.trim(),
        // Switching off clears the time: it would be in the past next time.
        ends_at: enabled ? draft.ends_at : null,
      }));
      toast.success(done);
      setConfirming(false);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="Maintenance mode"
      description="Takes the website and the app offline for everyone except admins, at once. Sign-in and this console keep working."
      actions={
        <button type="button" onClick={() => setPreviewing(true)} className="btn-ghost text-sm flex items-center gap-1.5">
          <Eye size={15} /> Preview
        </button>
      }
    >
      <div className={`card p-5 sm:p-6 space-y-5 hover:border-white/5 ${state.enabled ? 'border-red-500/50' : ''}`}>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {state.enabled ? <Badge tone="red">ON — visitors see the maintenance page</Badge> : <Badge tone="green">OFF — the site is open</Badge>}
          {state.updated_at && (
            <span className="text-white/50">
              {state.enabled ? 'Switched on' : 'Last changed'} {timeAgo(state.updated_at)}{state.updated_by ? ` by ${state.updated_by}` : ''}
            </span>
          )}
        </div>

        <fieldset disabled={readOnly} className="space-y-5">
        <Toggle
          checked={state.enabled}
          disabled={busy}
          tone="danger"
          onChange={(on) => (on ? setConfirming(true) : void save(false, 'Maintenance mode is off — the site is open again'))}
          label="Maintenance mode"
          hint={state.enabled
            ? 'On. Switch off to reopen the website and the app; open pages come back by themselves.'
            : 'Off. Switching on asks you to confirm first.'}
        />

        <div>
          <label htmlFor="maint-message" className="label">Message to visitors</label>
          <textarea
            id="maint-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={state.message_max}
            rows={3}
            placeholder={state.default_message}
            className="input resize-y"
          />
          <p className="text-xs text-white/45 mt-1">
            Left empty, visitors see the text above. {message.length}/{state.message_max}
          </p>
        </div>

        <div>
          <label htmlFor="maint-ends" className="label">Estimated return <span className="font-normal text-white/45">(optional, your time zone)</span></label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="maint-ends"
              type="datetime-local"
              value={endsLocal}
              min={toLocalInput(new Date().toISOString())}
              onChange={(e) => setEndsLocal(e.target.value)}
              className="input w-auto [color-scheme:dark]"
            />
            {endsLocal && <button type="button" onClick={() => setEndsLocal('')} className="text-sm text-white/55 hover:text-white">Clear</button>}
          </div>
          {endsLocal && !endsInPast && <p className="text-xs text-white/45 mt-1">Visitors see: {returnTime(new Date(endsLocal).toISOString()).at} (in their own time zone).</p>}
          {endsInPast && <p className="text-xs text-amber-300 mt-1">This time has passed — pick a later one or clear it.</p>}
        </div>

        {state.enabled && !readOnly && (
          <div className="flex justify-end">
            <button type="button" disabled={busy || !changed || endsInPast} onClick={() => void save(true, 'Maintenance message updated')} className="btn-solid">
              {busy ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        )}
        </fieldset>
      </div>

      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Turn on maintenance mode?"
        footer={
          <>
            <button type="button" onClick={() => setConfirming(false)} className="btn-ghost">Cancel</button>
            <button type="button" onClick={() => setPreviewing(true)} className="btn-ghost flex items-center gap-1.5"><Eye size={15} /> Preview</button>
            <button
              type="button"
              disabled={busy || endsInPast}
              onClick={() => void save(true, 'Maintenance mode is on')}
              className="px-5 py-2 rounded-lg font-bold bg-red-600 text-white hover:bg-red-500 disabled:opacity-40 flex items-center gap-1.5"
            >
              <Power size={15} /> {busy ? 'Turning on…' : 'Turn on maintenance'}
            </button>
          </>
        }
      >
        <div className="space-y-4 text-sm">
          <ul className="space-y-2 text-white/75">
            <li className="flex gap-2"><Wrench size={16} className="shrink-0 mt-0.5 text-red-400" /> Everyone on the website and the app sees the maintenance page straight away.</li>
            <li className="flex gap-2"><Wrench size={16} className="shrink-0 mt-0.5 text-red-400" /> The public API answers 503 “Service Unavailable”, so search engines come back later instead of indexing it.</li>
            <li className="flex gap-2"><Wrench size={16} className="shrink-0 mt-0.5 text-red-400" /> Admins, sign-in and this console keep working.</li>
          </ul>
          <div className="rounded-xl border border-white/10 bg-black/30 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-white/50 mb-1">Visitors will read</p>
            <p className="text-white/85 whitespace-pre-line break-words">{draft.message}</p>
            <p className="text-xs text-white/55 mt-2">{draft.ends_at ? `Estimated return: ${returnTime(draft.ends_at).at}` : 'No return time shown.'}</p>
          </div>
          {endsInPast && <p className="text-amber-300">The estimated return time has passed — change or clear it first.</p>}
        </div>
      </Modal>

      {previewing && <MaintenancePage view={draft} onClosePreview={() => setPreviewing(false)} />}
    </Section>
  );
}
