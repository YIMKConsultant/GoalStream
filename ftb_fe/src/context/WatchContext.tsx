import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext.js';
import { fetchQuota } from '../lib/watch.js';
import type { WatchQuota } from '../types.js';

/**
 * The viewer's daily watch allowance (guest per IP, or the signed-in
 * account), shared by every Watch button and the sidebar.
 */
interface WatchContextValue {
  quota: WatchQuota | null;
  refreshQuota: () => Promise<void>;
  /** This match was already opened today — reopening it is free. */
  watchedToday: (matchId: string) => boolean;
}

const WatchContext = createContext<WatchContextValue | null>(null);

export function WatchProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [quota, setQuota] = useState<WatchQuota | null>(null);

  const refreshQuota = useCallback(async () => {
    try { setQuota(await fetchQuota()); } catch { /* server down or old — keep what we have */ }
  }, []);

  // Signing in or out changes whose allowance this is.
  useEffect(() => { void refreshQuota(); }, [user?.id, user?.role, user?.daily_watch_limit, refreshQuota]);

  // The day resets at midnight; also pick up admin changes when the tab comes back.
  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === 'visible') void refreshQuota(); };
    document.addEventListener('visibilitychange', onFocus);
    const id = setInterval(refreshQuota, 5 * 60_000);
    return () => { document.removeEventListener('visibilitychange', onFocus); clearInterval(id); };
  }, [refreshQuota]);

  const value = useMemo<WatchContextValue>(() => ({
    quota,
    refreshQuota,
    watchedToday: (id) => !!quota?.watched_today.includes(id),
  }), [quota, refreshQuota]);

  return <WatchContext.Provider value={value}>{children}</WatchContext.Provider>;
}

export function useWatch(): WatchContextValue {
  const ctx = useContext(WatchContext);
  if (!ctx) throw new Error('useWatch must be used inside <WatchProvider>');
  return ctx;
}
