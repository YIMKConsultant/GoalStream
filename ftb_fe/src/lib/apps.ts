/**
 * The Android app's releases — types and the two calls that can't go through
 * lib/client.ts: uploading an APK (needs upload progress, so XHR) and an
 * admin downloading any build (needs the sign-in token, so not a plain link).
 *
 * Every other call is ordinary JSON through `api` from lib/client.ts.
 */

import { ApiError, clearStoredSession, readToken } from './client.js';
import { apiUrl } from './config.js';

export interface Check {
  level: 'ok' | 'warning' | 'error';
  code: string;
  message: string;
  overridable?: boolean;
}

/** What the server read out of an uploaded APK, waiting to be published. */
export interface UploadReview {
  upload_id: string;
  file_name: string;
  file_size: number;
  sha256: string;
  package_name: string | null;
  version_name: string;
  version_code: number;
  min_sdk: number | null;
  target_sdk: number | null;
  signer_sha256: string | null;
  signer_subject: string | null;
  debug_signed: boolean;
  checks: Check[];
  publishable: boolean;
  needs_override: boolean;
  expires_at: string;
}

export interface AppVersion {
  id: number;
  version_name: string;
  version_code: number;
  file_size: number;
  sha256: string;
  signer_sha256: string | null;
  signer_subject: string | null;
  debug_signed: boolean;
  min_sdk: number | null;
  target_sdk: number | null;
  release_notes: string;
  release_notes_list: string[];
  minimum_version_code: number;
  force_update: boolean;
  is_active: boolean;
  download_count: number;
  download_path: string;
  file_missing: boolean;
  published_by: string | null;
  published_at: string;
  updated_at: string;
}

export interface AdminApp {
  slug: string;
  name: string;
  description: string | null;
  package_name: string | null;
  available: boolean;
  active: AppVersion | null;
  version_count: number;
  highest_version_code: number | null;
  total_downloads: number;
  signer_sha256: string | null;
  signer_subject: string | null;
  max_upload_mb: number;
  updated_at: string | null;
}

export interface AppDetail {
  app: AdminApp;
  versions: AppVersion[];
  message?: string;
}

/** The website's view of an app (GET /api/apps). */
export interface PublicApp {
  slug: string;
  name: string;
  description: string | null;
  package_name: string | null;
  available: boolean;
  latest: {
    version_name: string;
    version_code: number;
    file_size: number;
    sha256: string;
    min_sdk: number | null;
    release_notes: string[];
    published_at: string;
    download_path: string;
  } | null;
  download_path: string;
}

// ── Formatting ──────────────────────────────────────────────────────────────

export function formatSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** "2b8ef228…dfee" — enough to compare signing keys by eye. */
export const shortKey = (hex: string | null | undefined) => (hex && hex.length >= 12 ? `${hex.slice(0, 8)}…${hex.slice(-4)}` : '—');

const ANDROID_VERSIONS: Record<number, string> = {
  21: '5.0', 22: '5.1', 23: '6', 24: '7.0', 25: '7.1', 26: '8.0', 27: '8.1', 28: '9', 29: '10',
  30: '11', 31: '12', 32: '12L', 33: '13', 34: '14', 35: '15', 36: '16', 37: '17',
};

/** API level → "Android 7.0 or newer". */
export function androidLabel(sdk: number | null | undefined): string | null {
  if (!sdk) return null;
  return `Android ${ANDROID_VERSIONS[sdk] ?? `API ${sdk}`}+`;
}

export const formatDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';

// ── Upload (XHR for progress) ───────────────────────────────────────────────

export interface UploadHandle {
  promise: Promise<UploadReview>;
  cancel: () => void;
}

/**
 * Streams the APK to the server as the raw request body. Resolves with the
 * server's review of it — nothing is published yet.
 */
export function uploadApk(slug: string, file: File, onProgress: (sent: number, total: number) => void): UploadHandle {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<UploadReview>((resolve, reject) => {
    xhr.open('POST', apiUrl(`/api/admin/apps/${encodeURIComponent(slug)}/uploads?name=${encodeURIComponent(file.name)}`));
    xhr.setRequestHeader('Content-Type', 'application/vnd.android.package-archive');
    xhr.setRequestHeader('Accept', 'application/json');
    const token = readToken();
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded, e.total); };
    xhr.onabort = () => reject(new ApiError('Upload cancelled', 0, { cancelled: true }));
    xhr.onerror = () => reject(new ApiError('The upload could not be sent — check your connection and try again', 0));
    xhr.onload = () => {
      let data: any = null;
      try { data = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      if (xhr.status === 401 && token) clearStoredSession();
      if (xhr.status >= 200 && xhr.status < 300 && data) return resolve(data as UploadReview);
      if (xhr.status === 413 && !data) return reject(new ApiError('The file is larger than uploads allow — ask your host to raise the upload size limit', 413));
      reject(new ApiError(data?.detail || `Upload failed (${xhr.status})`, xhr.status, data));
    };
    xhr.send(file);
  });
  return { promise, cancel: () => xhr.abort() };
}

// ── Admin download ──────────────────────────────────────────────────────────

/** Downloads any build (live or not) with the admin's token and saves it. */
export async function downloadBuild(slug: string, v: Pick<AppVersion, 'id' | 'version_name'>): Promise<void> {
  const token = readToken();
  const res = await fetch(apiUrl(`/api/admin/apps/${encodeURIComponent(slug)}/versions/${v.id}/download`), {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  }).catch(() => { throw new ApiError('Can’t connect right now — check your internet connection', 0); });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(data?.detail || `Download failed (${res.status})`, res.status, data);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}-${v.version_name}.apk`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Absolute public link for a path the server handed out (e.g. /api/apps/goalstream/download). */
export const publicLink = (path: string) => apiUrl(path);
