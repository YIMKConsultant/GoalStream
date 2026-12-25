/**
 * The admin console's side of our ads (/api/admin/ads). Only the admin
 * chunk imports this file.
 */
import { ApiError, readToken } from './client.js';
import type { Resolution, ServerRange } from '../pages/admin/timeRange.js';
import { apiUrl } from './config.js';
import type { AdFormat, Placement } from './ads.js';

export type AdStatus = 'running' | 'scheduled' | 'expired' | 'inactive';
export type Device = 'web' | 'app' | 'both';
/** How often a campaign comes up when a slot rotates: high ≈ 2× normal, max ≈ 4×. */
export type Priority = 'normal' | 'high' | 'max';

export interface AdminAd {
  id: number;
  title: string;
  advertiser: string | null;
  description: string | null;
  click_url: string | null;
  placements: Placement[];
  format: AdFormat | null;
  platform: Device;
  priority: Priority;
  starts_at: string;
  ends_at: string | null;
  active: boolean;
  status: AdStatus;
  /** Admin-only URL of the banner (needs the bearer token — see bannerObjectUrl). */
  media_url: string;
  mime_type: string;
  file_size: number;
  width: number | null;
  height: number | null;
  impressions: number;
  clicks: number;
  ctr: number;
  /** Why this campaign would not be delivered even while running. */
  issues: string[];
  created_at: string;
  updated_at: string;
}

export interface AdminPlacement {
  id: Placement;
  label: string;
  where: string;
  format: AdFormat;
  width: number;
  height: number;
  enabled: boolean;
}

export interface AdminAdList {
  ads: AdminAd[];
  counts: Record<AdStatus, number>;
  placements: AdminPlacement[];
  ads_enabled: boolean;
  max_upload_mb: number;
}

export interface UploadedBanner {
  upload_id: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  width: number;
  height: number;
  fits: AdFormat[];
  expires_at: string;
}

interface Counted { impressions: number; clicks: number; ctr: number }

/** GET /api/admin/ads/stats — one window, see ftb_be/server/ads/ads.ts report(). */
export interface AdReport {
  range: ServerRange;
  resolution: Resolution;
  detail_since: string | null;
  totals: Counted;
  /** One bar per step of the window (5 min, hour or day — range.step). */
  series: (Counted & { t: string })[];
  by_placement: (Counted & { placement: string; label: string })[];
  by_platform: (Counted & { platform: 'web' | 'app' })[];
  by_ad: (Counted & { id: number; title: string; advertiser: string | null; status: AdStatus })[];
}

export const FORMATS: Record<AdFormat, { label: string; width: number; height: number }> = {
  banner:      { label: 'Banner',      width: 320, height: 50 },
  leaderboard: { label: 'Leaderboard', width: 728, height: 90 },
  rectangle:   { label: 'Rectangle',   width: 300, height: 250 },
  popup:       { label: 'Pop-up',      width: 320, height: 480 },
};

const authHeaders = (): Record<string, string> => {
  const token = readToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
};

/** Sends the image file itself as the body; the server checks what it really is. */
export async function uploadBanner(file: File): Promise<UploadedBanner> {
  let res: Response;
  try {
    res = await fetch(apiUrl(`/api/admin/ads/upload?name=${encodeURIComponent(file.name)}`), {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    });
  } catch {
    throw new ApiError('The upload could not reach the server — check your connection', 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.detail || `Upload failed (${res.status})`, res.status, data);
  return data as UploadedBanner;
}

/** An object URL for an admin-only banner; revoke it when done. */
export async function bannerObjectUrl(path: string): Promise<string> {
  const res = await fetch(apiUrl(path), { headers: authHeaders() });
  if (!res.ok) throw new ApiError('Banner not found', res.status);
  return URL.createObjectURL(await res.blob());
}

export const percent = (ctr: number) => `${(ctr * 100).toFixed(ctr > 0 && ctr < 0.001 ? 3 : 2)}%`;
export const count = (n: number) => n.toLocaleString();

// ── One ad's tracking (/admin/ads/:id) ──────────────────────────────────────

/** GET /api/admin/ads/:id/tracking — see ftb_be/server/ads/ads.ts adTracking(). */
export interface AdTracking {
  ad: AdminAd;
  range: ServerRange & { bars: number };
  resolution: Resolution;
  detail_since: string | null;
  totals: Counted & { per_bar: number };
  /** The same length of time just before; null when it cannot be compared fairly. */
  previous: (Counted & { from: string; to: string }) | null;
  lifetime: Counted & { first_day: string | null; last_day: string | null; active_days: number };
  best: (Counted & { t: string }) | null;
  series: (Counted & { t: string })[];
  by_platform: (Counted & { platform: 'web' | 'app' })[];
  by_placement: (Counted & { placement: string; label: string; web: Counted; app: Counted })[];
}

/** Saves the ad's tracking as a CSV file (the endpoint needs the bearer token, so no plain link). */
export async function downloadTrackingCsv(id: number, rangeQuery: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/admin/ads/${id}/tracking.csv?${rangeQuery}`), { headers: authHeaders() });
  if (!res.ok) throw new ApiError(`Export failed (${res.status})`, res.status);
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `ad-${id}.csv`;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
