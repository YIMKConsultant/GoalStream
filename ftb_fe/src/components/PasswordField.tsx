import React, { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

/**
 * A password input with a show/hide toggle and an optional strength meter.
 *
 * The toggle is a real <button type="button">: a styled <span> would be
 * unreachable by keyboard. `aria-pressed` tells a screen reader the password
 * is currently visible.
 */
export default function PasswordField({
  value,
  onChange,
  name = 'password',
  label = 'Password',
  autoComplete = 'current-password',
  minLength,
  strength = false,
  hint = '',
  required = true,
}: {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  name?: string;
  label?: string;
  autoComplete?: string;
  minLength?: number;
  strength?: boolean;
  hint?: string;
  required?: boolean;
}) {
  const [shown, setShown] = useState(false);
  const id = useId();

  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <div className="relative">
        <input
          id={id}
          name={name}
          type={shown ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          autoComplete={autoComplete}
          minLength={minLength}
          required={required}
          className="input pr-12"
        />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-label={shown ? 'Hide password' : 'Show password'}
          aria-pressed={shown}
          className="absolute right-1 top-1/2 -translate-y-1/2 p-2.5 rounded-lg text-white/55 hover:text-brand-300 transition-colors"
        >
          {shown ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {strength && value ? <StrengthMeter value={value} /> : null}
      {hint && !(strength && value) && <p className="text-xs text-white/55 mt-1.5">{hint}</p>}
    </div>
  );
}

/**
 * Advisory only — the server enforces nothing but a minimum length, so a
 * meter that blocked submission would misstate which passwords are accepted.
 */
function StrengthMeter({ value }: { value: string }) {
  const score = [
    value.length >= 8,
    value.length >= 12,
    /[a-z]/.test(value) && /[A-Z]/.test(value),
    /\d/.test(value),
    /[^A-Za-z0-9]/.test(value),
  ].filter(Boolean).length;

  const LEVELS = [
    { label: 'Too short', bar: 'bg-red-500',   text: 'text-red-300',   width: 'w-1/5' },
    { label: 'Weak',      bar: 'bg-red-400',   text: 'text-red-300',   width: 'w-2/5' },
    { label: 'Fair',      bar: 'bg-amber-400', text: 'text-amber-300', width: 'w-3/5' },
    { label: 'Good',      bar: 'bg-brand-400', text: 'text-brand-300', width: 'w-4/5' },
    { label: 'Strong',    bar: 'bg-green-500', text: 'text-green-400', width: 'w-full' },
  ];
  const level = value.length < 8 ? LEVELS[0] : LEVELS[Math.max(1, Math.min(score - 1, LEVELS.length - 1))];

  return (
    <div className="mt-2 flex items-center gap-2.5">
      <div className="h-1 flex-1 rounded-full bg-white/10 overflow-hidden">
        <div className={`h-full ${level.bar} ${level.width} transition-all duration-300`} />
      </div>
      <span className={`text-[11px] font-bold ${level.text} shrink-0`}>{level.label}</span>
    </div>
  );
}
