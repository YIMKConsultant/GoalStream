import React, { useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import PasswordField from './PasswordField.js';
import { useToast } from './Toast.js';
import { api, clearStoredSession } from '../lib/client.js';

/**
 * Deletes the signed-in account for good (POST /api/me/delete). Two steps —
 * open, then confirm with the password and the word DELETE — so it cannot
 * happen by a slip. On success the browser forgets the account and lands on
 * /delete-account?done=1. Used on /profile and on the public /delete-account page.
 */
export default function DeleteAccount({ username }: { username: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/me/delete', { password });
      clearStoredSession();
      try { localStorage.removeItem('football_stream_favorites'); } catch { /* storage blocked */ }
      window.location.replace('/delete-account?done=1');
    } catch (err: any) {
      if (err?.status === 400) setError('That password is not right. Check it and try again.');
      else toast.error(err);
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn-ghost text-sm px-4 py-2.5 inline-flex items-center gap-2 text-red-300 hover:text-red-200 border-red-400/30">
        <Trash2 size={16} /> Delete my account…
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3 max-w-md rounded-xl border border-red-400/30 bg-red-500/6 p-4" aria-labelledby="delete-title">
      <p id="delete-title" className="flex items-start gap-2 text-sm text-red-200">
        <AlertTriangle size={18} className="shrink-0 mt-0.5" />
        <span>
          This permanently deletes <b>{username}</b>: your profile, favourites, support tickets and sign-ins on every device.
          It cannot be undone.
        </span>
      </p>
      <PasswordField label="Your password" name="current_password" autoComplete="current-password" value={password}
        onChange={(e) => { setPassword(e.target.value); setError(''); }} hint={error} />
      <label className="block">
        <span className="block text-sm font-semibold text-white/80 mb-1.5">Type DELETE to confirm</span>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false}
          className="input w-full" aria-describedby="delete-title" />
      </label>
      <div className="flex flex-wrap gap-2.5 pt-1">
        <button type="submit" disabled={busy || !password || typed.trim().toUpperCase() !== 'DELETE'}
          className="text-sm font-bold px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white disabled:opacity-40">
          {busy ? 'Deleting…' : 'Delete account for good'}
        </button>
        <button type="button" onClick={() => { setOpen(false); setPassword(''); setTyped(''); setError(''); }} className="btn-ghost text-sm px-4 py-2.5">
          Cancel
        </button>
      </div>
    </form>
  );
}
