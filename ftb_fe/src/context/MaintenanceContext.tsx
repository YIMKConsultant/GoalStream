import React, { createContext, useContext, useEffect, useState } from 'react';
import { MAINTENANCE_EVENT, POLL_MS, fetchMaintenance, type MaintenanceView } from '../lib/maintenance.js';

/**
 * The platform's maintenance state (see lib/maintenance.ts). Null until the
 * first answer; an unreachable server is not treated as maintenance.
 */
const MaintenanceContext = createContext<MaintenanceView | null>(null);

export function MaintenanceProvider({ children }: { children: React.ReactNode }) {
  const [view, setView] = useState<MaintenanceView | null>(null);

  // Pushed by the socket or a 503 answer.
  useEffect(() => {
    const onEvent = (e: Event) => setView((e as CustomEvent<MaintenanceView>).detail);
    window.addEventListener(MAINTENANCE_EVENT, onEvent);
    return () => window.removeEventListener(MAINTENANCE_EVENT, onEvent);
  }, []);

  // Asked on start, and again every POLL_MS while it is on — so the site
  // comes back by itself even if the socket cannot connect.
  const enabled = view?.enabled ?? false;
  useEffect(() => {
    let alive = true;
    const check = () => fetchMaintenance().then((v) => { if (alive) setView(v); }).catch(() => {});
    if (!enabled) { void check(); return () => { alive = false; }; }
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void check(); }, POLL_MS);
    return () => { alive = false; clearInterval(timer); };
  }, [enabled]);

  return <MaintenanceContext.Provider value={view}>{children}</MaintenanceContext.Provider>;
}

export const useMaintenance = () => useContext(MaintenanceContext);
