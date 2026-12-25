import React, { useEffect, useRef, useState } from 'react';
import { AppWindow, Check, CircleCheck, Compass, Copy, Ellipsis, Share, SquarePlus, X } from 'lucide-react';
import type { IosBrowser } from '../lib/platform.js';
import { copyText } from './ShareButton.js';

/**
 * How to put GoalStream on an iPhone / iPad Home Screen. iOS gives web pages
 * no install API, so this only explains the steps; it never claims an icon
 * was added. `browser` picks the variant: Safari's own steps, another
 * browser's share menu, an in-app browser (must move to Safari first), or
 * `null` for a computer (do it on the phone).
 *
 * Focus moves in while open, Tab stays inside, Escape and the backdrop close
 * it, and focus returns to the button that opened it.
 */

interface Props {
  browser: IosBrowser | null;
  onClose: () => void;
}

type Step = [icon: React.ReactNode, title: string, text: React.ReactNode];

const glyph = (Icon: typeof Share) => <Icon size={15} className="inline -mt-0.5 mx-0.5 text-brand-300" aria-hidden />;

export default function IosInstallGuide({ browser, onClose }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const link = browser === null ? `${window.location.origin}/app` : window.location.href;

  // Background stays still; focus moves in and comes back after.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => { document.body.style.overflow = overflow; before?.focus?.(); };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('a[href], button'));
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      const inside = dialogRef.current.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first || document.activeElement === dialogRef.current)) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && (!inside || document.activeElement === last)) {
        e.preventDefault(); first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const copy = async () => setCopied((await copyText(link)) ? 'copied' : 'failed');

  const addSteps: Step[] = [
    [<Share size={18} />, 'Tap the Share icon',
      browser === 'other-browser'
        ? <>Find {glyph(Share)} Share in the address bar or the browser's menu.</>
        : <>On iPhone it's in the bar at the bottom — if you only see {glyph(Ellipsis)}, tap that first. On iPad it's at the top right.</>],
    [<SquarePlus size={18} />, 'Choose “Add to Home Screen”', <>Scroll down the list if you don't see it — tap {glyph(Ellipsis)} More or “View More” to show it.</>],
    [<AppWindow size={18} />, 'Keep “Open as Web App” on', 'If the switch is shown, leave it on so GoalStream opens full screen like an app.'],
    [<Check size={18} />, 'Tap “Add”', 'GoalStream appears on your Home Screen. Open it from there from now on.'],
  ];

  const steps: Step[] =
    browser === 'in-app'
      ? [
          [<Compass size={18} />, 'Open this page in Safari', <>This app's built-in browser can't add to the Home Screen. Tap {glyph(Ellipsis)} or {glyph(Share)} and choose “Open in Safari” (or “Open in browser”). No such option? Copy the link below and paste it into Safari.</>],
          ...addSteps,
        ]
      : browser === null
        ? [
            [<Compass size={18} />, 'Open GoalStream in Safari on your iPhone or iPad', <>Go to <span className="font-mono text-white/80 break-all">{link}</span> — or copy the link and send it to yourself.</>],
            ...addSteps,
          ]
        : [
            [<Compass size={18} />, browser === 'safari' ? 'You’re in Safari' : 'Open this page in your browser',
              browser === 'safari' ? 'Good — Safari can add GoalStream to your Home Screen.' : 'Chrome, Edge and Firefox can do this on iOS 16.4 and newer. If you don’t see the option, open the page in Safari instead.'],
            ...addSteps,
          ];

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-6 motion-safe:animate-fade-in"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ios-install-title"
        tabIndex={-1}
        className="relative w-full sm:max-w-md max-h-[92dvh] overflow-y-auto outline-none bg-pitch-800 ring-1 ring-white/10
                   rounded-t-2xl sm:rounded-2xl shadow-2xl p-6 pb-[calc(var(--safe-bottom)+1.5rem)] sm:pb-6 motion-safe:animate-pop-in"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close instructions"
          className="absolute top-3 right-3 flex h-9 w-9 items-center justify-center rounded-full text-white/60 hover:text-white hover:bg-white/10 transition-colors
                     focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
        >
          <X size={18} />
        </button>

        <h2 id="ios-install-title" className="font-bold text-lg pr-10">Add GoalStream to your Home Screen</h2>
        <p className="text-sm text-white/50 mt-1">Free, no App Store needed. It takes a few seconds.</p>

        <ol className="mt-5 space-y-4">
          {steps.map(([icon, title, text], i) => (
            <li key={title} className="flex gap-3">
              <span className="relative h-9 w-9 shrink-0 rounded-xl bg-brand-400/15 ring-1 ring-brand-400/30 text-brand-300 flex items-center justify-center">
                {icon}
                <span className="absolute -top-1.5 -left-1.5 h-4.5 min-w-4.5 px-1 rounded-full bg-pitch-900 ring-1 ring-brand-400/40 text-[10px] font-bold text-brand-200 flex items-center justify-center">
                  {i + 1}
                </span>
              </span>
              <span className="text-sm text-white/60 min-w-0"><b className="text-white/85 block">{title}</b>{text}</span>
            </li>
          ))}
        </ol>

        {browser !== 'safari' && (
          <button type="button" onClick={copy} aria-live="polite" className="btn-ghost w-full mt-6 inline-flex items-center justify-center gap-2 text-sm">
            {copied === 'copied' ? <><CircleCheck size={16} className="text-green-400" /> Link copied</>
              : copied === 'failed' ? <><Copy size={16} /> Couldn’t copy — press and hold the address bar</>
                : <><Copy size={16} /> Copy link</>}
          </button>
        )}

        <button type="button" onClick={onClose} className="btn-primary w-full mt-3">Got it</button>
      </div>
    </div>
  );
}
