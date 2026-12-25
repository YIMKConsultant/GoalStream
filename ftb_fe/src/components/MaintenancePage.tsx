import React from 'react';
import { Clock, Wrench, X } from 'lucide-react';
import lockupImg from '../assets/goalstream-logo-dark.webp';
import { returnTime, type MaintenanceView } from '../lib/maintenance.js';
import { useSeo } from '../lib/seo.js';

/**
 * The full-screen page shown to everyone while maintenance mode is on
 * (App.tsx), and in Admin → Settings as a preview. Black, white and red;
 * the logo large and centred; nothing moves.
 *
 * Kept out of search results (noindex); the API answers 503 meanwhile.
 * The site returns by itself when maintenance ends (MaintenanceContext).
 */
export default function MaintenancePage({ view, onClosePreview }: {
  view: Pick<MaintenanceView, 'message' | 'ends_at'>;
  /** Set when an admin is previewing: shows a bar to close it. */
  onClosePreview?: () => void;
}) {
  const preview = Boolean(onClosePreview);
  // A preview leaves the admin page's own title and tags alone.
  useSeo(preview ? null : {
    title: 'Down for maintenance — GoalStream',
    description: 'GoalStream is down for scheduled maintenance and will be back soon.',
    noindex: true,
  });
  const back = view.ends_at ? returnTime(view.ends_at) : null;

  return (
    <div
      className={`${preview ? 'fixed inset-0 z-[120] overflow-y-auto' : 'min-h-dvh'} bg-black text-white flex flex-col`}
      role={preview ? 'dialog' : undefined}
      aria-modal={preview || undefined}
      aria-label={preview ? 'Maintenance page preview' : undefined}
    >
      {preview && (
        <div className="sticky top-0 z-10 flex items-center gap-3 bg-red-600 px-4 py-2.5 text-sm font-semibold text-white">
          <span className="flex-1">Preview — this is what visitors see while maintenance mode is on.</span>
          <button type="button" onClick={onClosePreview} className="inline-flex items-center gap-1.5 rounded-md bg-black/25 px-3 py-1.5 hover:bg-black/40">
            <X size={15} /> Close preview
          </button>
        </div>
      )}

      <main className="flex-1 flex flex-col items-center justify-center px-6 py-14 text-center">
        <img
          src={lockupImg}
          alt="GoalStream"
          width={448}
          height={336}
          className="w-[min(380px,78vw)] h-auto"
          draggable={false}
        />

        <div className="mt-8 flex h-16 w-16 items-center justify-center rounded-full border-2 border-red-600 text-red-500" aria-hidden="true">
          <Wrench size={30} strokeWidth={2.2} />
        </div>

        <h1 className="mt-7 text-4xl sm:text-6xl font-black tracking-tight leading-[1.05]">
          We’ll Be Back Soon
        </h1>
        <div className="mt-5 h-1 w-16 rounded-full bg-red-600" aria-hidden="true" />

        <p className="mt-6 max-w-xl text-base sm:text-lg leading-relaxed text-white/80 whitespace-pre-line break-words">
          {view.message}
        </p>

        {back && (
          <div className="mt-9 inline-flex flex-col items-center rounded-2xl border border-white/15 px-7 py-4">
            <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.18em] text-red-500">
              <Clock size={14} /> Estimated return
            </span>
            <span className="mt-1.5 text-lg sm:text-xl font-bold">{back.at}</span>
            {back.from && <span className="mt-0.5 text-sm text-white/60">{back.from}</span>}
          </div>
        )}

        <p className="mt-10 text-sm text-white/55">This page returns to GoalStream by itself as soon as we’re back.</p>
      </main>

      <footer className="border-t border-white/10 px-6 py-5 text-center text-xs text-white/55">
        © {new Date().getFullYear()} GoalStream
      </footer>
    </div>
  );
}
