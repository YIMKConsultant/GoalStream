import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { PLAY_STORE_URL } from '../lib/stores.js';
import { detectPlatform, isStandalone } from '../lib/platform.js';

const DISMISSED_KEY = 'gs.appBanner.dismissed';

/**
 * "Get the app" strip at the top of the site, for Android phones only, once
 * the app is on Google Play (VITE_PLAY_STORE_URL). Closing it hides it for 30
 * days. Not shown in the installed web app or on desktop.
 */
export default function AppBanner() {
  const [hidden, setHidden] = useState(() => {
    if (!PLAY_STORE_URL || detectPlatform() !== 'android' || isStandalone()) return true;
    try {
      const at = Number(localStorage.getItem(DISMISSED_KEY));
      return Number.isFinite(at) && Date.now() - at < 30 * 86_400_000;
    } catch {
      return false;
    }
  });
  if (hidden) return null;

  const dismiss = () => {
    setHidden(true);
    try { localStorage.setItem(DISMISSED_KEY, String(Date.now())); } catch { /* storage blocked */ }
  };

  return (
    <div className="lg:hidden flex items-center gap-3 px-4 py-2.5 bg-pitch-800 border-b border-white/5">
      <img src="/icon-192.png" alt="" width={36} height={36} className="rounded-lg bg-white shrink-0" />
      <div className="min-w-0 flex-1 leading-tight">
        <p className="text-sm font-bold truncate">GoalStream app</p>
        <p className="text-xs text-white/60 truncate">Live scores on your phone. Free on Google Play.</p>
      </div>
      <a href={PLAY_STORE_URL} target="_blank" rel="noopener" className="btn-primary text-xs px-3.5 py-2 shrink-0">Get</a>
      <button type="button" onClick={dismiss} aria-label="Close" className="p-2 -mr-2 text-white/60 hover:text-white shrink-0">
        <X size={16} />
      </button>
      <Link to="/app" className="sr-only">More about the app</Link>
    </div>
  );
}
