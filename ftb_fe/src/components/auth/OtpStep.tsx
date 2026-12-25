import React, { useEffect, useState } from 'react';
import { MailCheck, RotateCw, Timer } from 'lucide-react';
import OtpInput from './OtpInput.js';

/** Seconds left until `expiresAt`, ticking every second. */
export function useCountdown(expiresAt: number | null): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [expiresAt]);
  return expiresAt ? Math.max(0, Math.ceil((expiresAt - now) / 1000)) : 0;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * "Enter the code we emailed you": six boxes, a live 2-minute countdown,
 * Resend once it runs out, and a way back to change the email.
 */
export default function OtpStep({
  email, expiresAt, ttlSeconds, error, busy, resending, onVerify, onResend, onBack, submitLabel = 'Verify',
  backLabel = 'Use a different email',
}: {
  email: string;
  /** Epoch ms when the code stops working. */
  expiresAt: number;
  ttlSeconds: number;
  error?: string;
  busy?: boolean;
  resending?: boolean;
  onVerify: (code: string) => void;
  onResend: () => void;
  onBack: () => void;
  submitLabel?: string;
  backLabel?: string;
}) {
  const [code, setCode] = useState('');
  const left = useCountdown(expiresAt);
  const expired = left === 0;
  const pct = Math.max(0, Math.min(100, (left / ttlSeconds) * 100));

  // A fresh code, or a wrong one, clears the boxes and puts the cursor back in the first.
  const [round, setRound] = useState(0);
  useEffect(() => { setCode(''); setRound((r) => r + 1); }, [expiresAt]);
  useEffect(() => { if (error) { setCode(''); setRound((r) => r + 1); } }, [error]);

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (code.length === 6 && !expired && !busy) onVerify(code);
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="flex items-start gap-3 rounded-xl bg-brand-400/10 ring-1 ring-brand-400/25 px-4 py-3">
        <MailCheck size={20} className="text-brand-300 shrink-0 mt-0.5" />
        <p className="text-sm text-white/70">
          We sent a 6-digit code to <b className="text-white break-all">{email}</b>. Check your inbox (and spam).
        </p>
      </div>

      <OtpInput key={round} value={code} onChange={setCode} onComplete={(c) => { if (!expired && !busy) onVerify(c); }} disabled={busy || expired} invalid={!!error} />

      {error && <p className="text-sm text-red-300 -mt-2" role="alert">{error}</p>}

      <div>
        <div className="flex items-center justify-between text-sm mb-1.5">
          <span className={`flex items-center gap-1.5 font-semibold tabular-nums ${expired ? 'text-red-300' : left <= 30 ? 'text-amber-300' : 'text-white/60'}`}>
            <Timer size={15} /> {expired ? 'Code expired' : `Expires in ${mmss(left)}`}
          </span>
          <button
            type="button"
            onClick={onResend}
            disabled={!expired || resending}
            className="flex items-center gap-1.5 font-semibold text-brand-300 hover:underline disabled:text-white/50 disabled:no-underline disabled:cursor-not-allowed"
            title={expired ? 'Send a new code' : 'You can ask for a new code when the timer runs out'}
          >
            <RotateCw size={14} className={resending ? 'animate-spin' : ''} /> {resending ? 'Sending…' : 'Resend code'}
          </button>
        </div>
        <div className="h-1.5 rounded-full bg-white/8 overflow-hidden">
          <div
            className={`h-full rounded-full transition-[width] duration-300 ${left <= 30 ? 'bg-amber-300' : 'bg-brand-trail'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <button type="submit" disabled={busy || expired || code.length !== 6} className="btn-primary w-full py-3 disabled:opacity-50">
        {busy ? 'Checking…' : submitLabel}
      </button>

      <button type="button" onClick={onBack} className="w-full text-sm text-white/60 hover:text-brand-300">
        {backLabel}
      </button>
    </form>
  );
}
