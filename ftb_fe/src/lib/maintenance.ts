import { apiUrl } from './config.js';

/**
 * Maintenance mode, as the website sees it. The server decides (Admin →
 * Settings → Maintenance mode, server/maintenance.ts) and tells every
 * client the same thing three ways, whichever arrives first:
 *
 *   - GET /api/maintenance, on start and every POLL_MS while it is on;
 *   - the live socket's `maintenance` event (DataContext), on connect and
 *     the moment an admin switches it;
 *   - any API call answered 503 with code MAINTENANCE (lib/client.ts, lib/api.ts).
 *
 * Each of those calls report(), and MaintenanceContext listens.
 */

export interface MaintenanceView {
  enabled: boolean;
  message: string;
  /** Estimated return (ISO), or null. */
  ends_at: string | null;
  retry_after: number | null;
}

export const MAINTENANCE_EVENT = 'goalstream:maintenance';
export const POLL_MS = 30_000;

export function report(view: MaintenanceView) {
  window.dispatchEvent(new CustomEvent<MaintenanceView>(MAINTENANCE_EVENT, { detail: view }));
}

/** A 503 maintenance answer from the API: announce it. Safe to call with any response. */
export async function noticeMaintenance(res: Response): Promise<void> {
  if (res.status !== 503) return;
  try {
    const body = await res.clone().json();
    if (body?.code === 'MAINTENANCE' && body.maintenance) report(body.maintenance as MaintenanceView);
  } catch { /* not a maintenance answer */ }
}

export async function fetchMaintenance(): Promise<MaintenanceView> {
  const res = await fetch(apiUrl('/api/maintenance'), { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** "Sunday 26 October, 14:30" in the visitor's own time zone, and "in about 2 hours". */
export function returnTime(iso: string): { at: string; from: string | null } {
  const d = new Date(iso);
  const at = d.toLocaleString([], { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const mins = Math.round((d.getTime() - Date.now()) / 60_000);
  if (mins <= 0) return { at, from: null };
  if (mins < 60) return { at, from: `in about ${mins} minute${mins === 1 ? '' : 's'}` };
  const h = Math.round(mins / 60);
  if (h < 48) return { at, from: `in about ${h} hour${h === 1 ? '' : 's'}` };
  return { at, from: `in about ${Math.round(h / 24)} days` };
}
