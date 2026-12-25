import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';
import { errorMessage } from '../lib/client.js';

/**
 * Short-lived notices in the bottom corner — "Saved", "That username is
 * taken". `toast.error(err)` accepts an Error straight from lib/client.ts.
 */

type Tone = 'success' | 'error' | 'info';
interface ToastItem { id: number; tone: Tone; message: string; leaving: boolean }

interface ToastApi {
  success: (message: string) => void;
  error: (err: unknown) => void;
  info: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const TONES: Record<Tone, { icon: typeof Info; cls: string }> = {
  success: { icon: CheckCircle2, cls: 'border-green-500/40 text-green-300' },
  error:   { icon: AlertTriangle, cls: 'border-red-500/40 text-red-300' },
  info:    { icon: Info, cls: 'border-brand-400/40 text-brand-300' },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), 200);
  }, []);

  const push = useCallback((tone: Tone, message: string) => {
    const id = nextId.current++;
    // Keep the stack short; a burst of errors should not cover the page.
    setItems((list) => [...list.slice(-3), { id, tone, message, leaving: false }]);
    setTimeout(() => dismiss(id), tone === 'error' ? 6000 : 3500);
  }, [dismiss]);

  const api = useMemo<ToastApi>(() => ({
    success: (m) => push('success', m),
    error: (err) => push('error', errorMessage(err)),
    info: (m) => push('info', m),
  }), [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        className="fixed z-[100] bottom-4 right-4 left-4 sm:left-auto sm:w-96 flex flex-col gap-2.5 pb-safe pointer-events-none"
      >
        {items.map((t) => {
          const { icon: Icon, cls } = TONES[t.tone];
          return (
            <div
              key={t.id}
              role={t.tone === 'error' ? 'alert' : 'status'}
              className={`pointer-events-auto flex items-start gap-3 bg-pitch-800/95 backdrop-blur border rounded-xl
                          px-4 py-3 shadow-2xl ${cls} ${t.leaving ? 'animate-toast-out' : 'animate-toast-in'}`}
            >
              <Icon size={18} className="shrink-0 mt-0.5" />
              <p className="flex-1 text-sm text-white/85">{t.message}</p>
              <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="text-white/55 hover:text-white transition-colors">
                <X size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
