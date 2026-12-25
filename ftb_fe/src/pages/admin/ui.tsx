import React, { createContext, useContext, useEffect } from 'react';
import { X, type LucideIcon } from 'lucide-react';

/**
 * Shared admin furniture. Presentational only — no data fetching, so each
 * page keeps full control of its own loading and error handling.
 */

/**
 * True inside a console section the admin has at "View only" (set by the
 * route Guard in AdminApp.tsx). Pages hide or disable whatever would change
 * something; the server refuses those requests anyway.
 */
export const ReadOnlyContext = createContext(false);
export const useReadOnly = () => useContext(ReadOnlyContext);

export function Section({ title, description, actions, children }: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-9">
      <div className="flex flex-wrap items-start gap-3 mb-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold">{title}</h2>
          {description && <p className="text-white/40 text-sm mt-0.5">{description}</p>}
        </div>
        {actions && <div className="flex gap-2 shrink-0 max-w-full">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export function Stat({ icon: Icon, label, value, hint, tone }: {
  icon: LucideIcon;
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: 'live' | 'warn';
}) {
  const valueCls = tone === 'live' ? 'text-red-400' : tone === 'warn' ? 'text-amber-300' : '';
  return (
    <div className="card p-5 hover:border-white/5">
      <div className="flex items-center gap-2 text-white/40 text-xs font-semibold uppercase tracking-wide mb-2">
        <Icon size={14} /> {label}
      </div>
      <p className={`text-2xl sm:text-3xl font-black tabular-nums ${valueCls}`}>{value}</p>
      {hint && <p className="text-xs text-white/40 mt-1">{hint}</p>}
    </div>
  );
}

const TONES = {
  neutral: 'bg-white/8 text-white/60 ring-white/10',
  brand:   'bg-brand-400/15 text-brand-300 ring-brand-400/30',
  green:   'bg-green-500/15 text-green-400 ring-green-500/30',
  amber:   'bg-amber-400/15 text-amber-300 ring-amber-400/30',
  red:     'bg-red-500/15 text-red-300 ring-red-500/30',
};

export function Badge({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: keyof typeof TONES }) {
  return <span className={`pill ${TONES[tone]}`}>{children}</span>;
}

export function EmptyState({ icon: Icon, title, children }: { icon?: LucideIcon; title: string; children?: React.ReactNode }) {
  return (
    <div className="card p-10 text-center hover:border-white/5">
      {Icon && <Icon size={34} className="mx-auto text-white/15 mb-3" />}
      <p className="font-bold text-white/70">{title}</p>
      {children && <p className="text-sm text-white/35 mt-1.5 max-w-md mx-auto">{children}</p>}
    </div>
  );
}

/** A modal dialog. Locks the page behind it and closes on Escape. */
export function Modal({ open, onClose, title, children, footer }: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative w-full sm:max-w-xl max-h-[92dvh] flex flex-col bg-pitch-800 border border-white/10
                   rounded-t-2xl sm:rounded-2xl shadow-2xl animate-toast-in"
      >
        <div className="flex items-center gap-3 px-5 sm:px-6 py-4 border-b border-white/8 shrink-0">
          <h3 className="font-bold text-lg flex-1 min-w-0 truncate">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="p-2 -mr-2 text-white/40 hover:text-white transition-colors">
            <X size={20} />
          </button>
        </div>
        <div className="px-5 sm:px-6 py-5 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <div className="px-5 sm:px-6 py-4 border-t border-white/8 flex flex-wrap gap-2.5 justify-end shrink-0 pb-safe">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

/** "3 min ago" — for last sign-in and feed freshness. */
export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
}

/** A labelled on/off switch — a checkbox underneath, so it works with the keyboard. */
export function Toggle({ checked, onChange, disabled, label, hint, tone = 'brand' }: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label: string;
  hint?: string;
  tone?: 'brand' | 'danger';
}) {
  const on = tone === 'danger' ? 'border-red-500/40 bg-red-500/10' : 'border-brand-400/40 bg-brand-400/10';
  const track = checked ? (tone === 'danger' ? 'bg-red-400' : 'bg-brand-400') : 'bg-white/15';
  return (
    <label className={`flex items-start gap-3 rounded-xl border p-3.5 transition-colors ${checked ? on : 'border-white/10 bg-white/[0.02]'} ${
      disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:border-white/20'}`}>
      <span className="relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center">
        <input type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span className={`h-5 w-9 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-brand-400/60 ${track}`} />
        <span className={`absolute left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4' : ''}`} />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-white/90">{label}</span>
        {hint && <span className="block text-xs text-white/45 mt-0.5">{hint}</span>}
      </span>
    </label>
  );
}
