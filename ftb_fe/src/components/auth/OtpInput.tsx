import React, { useEffect, useRef } from 'react';

/**
 * Six boxes for a 6-digit email code. Typing moves to the next box,
 * Backspace goes back, and pasting "123456" (or "123 456") fills all six.
 * `autoComplete="one-time-code"` lets phones offer the code from the email.
 */
export default function OtpInput({ value, onChange, onComplete, disabled, invalid, autoFocus = true }: {
  value: string;
  onChange: (v: string) => void;
  onComplete?: (v: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? '');

  useEffect(() => { if (autoFocus) refs.current[0]?.focus(); }, [autoFocus]);

  const set = (next: string) => {
    const clean = next.replace(/\D/g, '').slice(0, 6);
    onChange(clean);
    if (clean.length === 6) onComplete?.(clean);
  };

  const onInput = (i: number, raw: string) => {
    const typed = raw.replace(/\D/g, '');
    if (!typed) return;
    if (typed.length > 1) {                    // paste / autofill into one box
      set(typed);
      refs.current[Math.min(typed.length, 5)]?.focus();
      return;
    }
    const arr = [...digits];
    arr[i] = typed;
    set(arr.join(''));
    if (i < 5) refs.current[i + 1]?.focus();
  };

  const onKeyDown = (i: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      const arr = [...digits];
      if (arr[i]) { arr[i] = ''; set(arr.join('')); }
      else if (i > 0) { arr[i - 1] = ''; set(arr.join('')); refs.current[i - 1]?.focus(); }
    } else if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus();
    else if (e.key === 'ArrowRight' && i < 5) refs.current[i + 1]?.focus();
  };

  return (
    <div className="flex justify-between gap-2 sm:gap-3" role="group" aria-label="6-digit code">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          value={d}
          onChange={(e) => onInput(i, e.target.value)}
          onKeyDown={(e) => onKeyDown(i, e)}
          onPaste={(e) => { e.preventDefault(); set(e.clipboardData.getData('text')); refs.current[5]?.focus(); }}
          onFocus={(e) => e.target.select()}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={6}
          disabled={disabled}
          aria-label={`Digit ${i + 1}`}
          className={`w-full min-w-0 h-14 sm:h-16 rounded-xl bg-pitch-900 border text-center text-2xl font-extrabold tabular-nums
            text-white outline-none transition-colors disabled:opacity-50
            ${invalid ? 'border-red-500/70 focus:border-red-400' : d ? 'border-brand-400/60' : 'border-white/15'}
            focus:border-brand-400 focus:ring-2 focus:ring-brand-400/25`}
        />
      ))}
    </div>
  );
}
