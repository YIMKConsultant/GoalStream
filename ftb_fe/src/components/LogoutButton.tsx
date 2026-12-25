import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext.js';

/**
 * The sign-out icon button, with a "Log out?" confirmation first
 * (Log out / No). Used in the sidebar and the admin header. The dialog is
 * portalled to <body> so it covers the page even from the mobile drawer.
 */
export default function LogoutButton({ className = '', size = 18 }: { className?: string; size?: number }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = previous; window.removeEventListener('keydown', onKey); };
  }, [open, busy]);

  const confirm = async () => {
    setBusy(true);
    await logout();   // removes the token and reloads the page
  };

  return (
    <>
      <button onClick={() => setOpen(true)} title="Log out" aria-label="Log out" className={className}>
        <LogOut size={size} />
      </button>

      {open && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => !busy && setOpen(false)} aria-hidden="true" />
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="logout-title"
            className="relative w-full max-w-sm bg-pitch-800 border border-white/10 rounded-2xl shadow-2xl p-6 animate-toast-in text-center"
          >
            <span className="mx-auto mb-4 w-12 h-12 rounded-full bg-red-500/15 ring-1 ring-red-500/30 flex items-center justify-center text-red-300">
              <LogOut size={22} />
            </span>
            <h3 id="logout-title" className="text-lg font-extrabold">Log out?</h3>
            <p className="text-sm text-white/50 mt-1.5">
              {user ? <>You're signed in as <b className="text-white/80">{user.username}</b>. </> : null}
              You can keep browsing as a guest.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-2.5">
              <button autoFocus onClick={() => setOpen(false)} disabled={busy} className="btn-ghost py-2.5">No</button>
              <button
                onClick={() => void confirm()}
                disabled={busy}
                className="py-2.5 rounded-lg font-bold bg-red-500/90 hover:bg-red-500 text-white transition-colors disabled:opacity-60"
              >
                {busy ? 'Logging out…' : 'Log out'}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
